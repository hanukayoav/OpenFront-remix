// @vitest-environment node
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthApp, type AuthAppHandle } from "../../src/auth/AuthApp";
import { AuthStore } from "../../src/auth/AuthStore";
import { KeyManager } from "../../src/auth/KeyManager";
import { resolveApiBase } from "../../src/core/ApiBase";
import { UserRivalriesResponseSchema } from "../../src/core/ApiSchemas";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
} from "../../src/core/game/Game";
import { GameServer } from "../../src/server/GameServer";

vi.mock("../../src/server/Archive", () => ({
  archive: vi.fn(),
  finalizeGameRecord: vi.fn((record: unknown) => record),
}));

vi.mock("../../src/server/Rivalries", () => ({
  fetchMatchRivalries: vi.fn(),
  reportMatchRivalries: vi.fn(),
}));

import {
  fetchMatchRivalries,
  reportMatchRivalries,
} from "../../src/server/Rivalries";

describe("Rivalry API endpoints and AuthStore persistence", () => {
  let tempDir: string;
  let server: http.Server;
  let baseUrl: string;
  let auth: AuthAppHandle;
  const audience = "frontierx.dpdns.org";
  const issuer = resolveApiBase(audience);
  const serverApiKey = "test-rivalry-api-key-987654";

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "frontierx-rivalry-test-"));
    const keyManager = await KeyManager.create({
      issuer,
      audience,
      keyFilePath: path.join(tempDir, "ed25519-jwk.json"),
    });
    const store = new AuthStore({
      dbPath: path.join(tempDir, "auth.sqlite"),
    });
    auth = await createAuthApp({
      issuer,
      audience,
      apiKey: serverApiKey,
      keyManager,
      store,
      dataDir: tempDir,
      allowedOrigins: [`https://${audience}`, "http://localhost:*"],
      verifyTurnstile: async () => ({ ok: true }),
    });
    server = http.createServer(auth.app);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve()),
    );
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Expected bound server port");
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    auth.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("ingests match rivalries idempotently, tracks nemesis and revenge, and serves lookup + @me endpoints", async () => {
    const userA = auth.store.createGuestUser();
    const userB = auth.store.createGuestUser();
    const tokenA = (
      await auth.keyManager.signAccessToken({
        userUuid: userA.uuid,
        provider: "frontierx",
      })
    ).jwt;

    // Match 1: B eliminates A and betrays A -> B becomes A's nemesis.
    const match1Payload = {
      gameId: "match_0001",
      participants: [
        { publicId: userA.publicId, username: "Alice" },
        { publicId: userB.publicId, username: "Bob" },
      ],
      pairs: [
        {
          actorPublicId: userB.publicId,
          targetPublicId: userA.publicId,
          eliminations: 1,
          clashes: 2,
          betrayals: 1,
        },
      ],
    };

    const res1 = await fetch(`${baseUrl}/rivalries/match-summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": serverApiKey,
      },
      body: JSON.stringify(match1Payload),
    });
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as {
      status: string;
      updatedPairs: number;
    };
    expect(body1.status).toBe("ok");
    expect(body1.updatedPairs).toBe(1);

    // Duplicate ingest of the same gameId must be ignored.
    const dupRes = await fetch(`${baseUrl}/rivalries/match-summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": serverApiKey,
      },
      body: JSON.stringify(match1Payload),
    });
    expect(dupRes.status).toBe(200);
    const dupBody = (await dupRes.json()) as {
      status: string;
      updatedPairs: number;
    };
    expect(dupBody.status).toBe("duplicate");
    expect(dupBody.updatedPairs).toBe(0);

    // Match lookup should identify Bob as Alice's nemesis.
    const lookupRes = await fetch(`${baseUrl}/rivalries/match-lookup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": serverApiKey,
      },
      body: JSON.stringify({
        publicIds: [userA.publicId, userB.publicId],
      }),
    });
    expect(lookupRes.status).toBe(200);
    const lookupJson = (await lookupRes.json()) as {
      rivalriesByPublicId: Record<
        string,
        Array<{
          opponentPublicId: string;
          standing: string;
          eliminationsByThem: number;
          betrayalsByThem: number;
        }>
      >;
    };
    expect(lookupJson.rivalriesByPublicId[userA.publicId]).toHaveLength(1);
    expect(lookupJson.rivalriesByPublicId[userA.publicId][0]).toMatchObject({
      opponentPublicId: userB.publicId,
      standing: "nemesis",
      eliminationsByThem: 1,
      betrayalsByThem: 1,
    });

    // Match 2: Alice gets revenge on her nemesis Bob.
    const res2 = await fetch(`${baseUrl}/rivalries/match-summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": serverApiKey,
      },
      body: JSON.stringify({
        gameId: "match_0002",
        participants: [
          { publicId: userA.publicId, username: "Alice" },
          { publicId: userB.publicId, username: "Bob" },
        ],
        pairs: [
          {
            actorPublicId: userA.publicId,
            targetPublicId: userB.publicId,
            eliminations: 1,
            clashes: 1,
            betrayals: 0,
          },
        ],
      }),
    });
    expect(res2.status).toBe(200);

    // GET /users/@me/rivalries returns updated tally including revengeKills = 1.
    const meRes = await fetch(`${baseUrl}/users/@me/rivalries`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
      },
    });
    expect(meRes.status).toBe(200);
    const parsedMe = UserRivalriesResponseSchema.parse(await meRes.json());
    expect(parsedMe.rivalries).toHaveLength(1);
    expect(parsedMe.rivalries[0]).toMatchObject({
      opponentPublicId: userB.publicId,
      opponentName: "Bob",
      matchesTogether: 2,
      eliminationsByMe: 1,
      eliminationsByThem: 1,
      revengeKills: 1,
    });
  });

  it("rejects unauthorized rivalry server endpoints", async () => {
    const res = await fetch(`${baseUrl}/rivalries/match-lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicIds: ["a", "b"] }),
    });
    expect(res.status).toBe(401);
  });
});

describe("GameServer rivalry integration", () => {
  function makeMockLogger() {
    return {
      child: vi.fn().mockReturnThis(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as any;
  }

  function makeFakeClient(
    clientID: string,
    publicId: string,
    username: string,
  ) {
    return {
      clientID,
      persistentID: `persist-${clientID}`,
      publicId,
      friends: [],
      username,
      clanTag: null,
      role: null,
      cosmetics: undefined,
      ip: `10.0.0.${clientID.charCodeAt(0)}`,
      lastPing: Date.now(),
      reportedWinner: null,
      ws: {
        OPEN: 1,
        readyState: 1,
        send: vi.fn(),
        close: vi.fn(),
      },
    } as any;
  }

  function makeValidConfig(overrides: Record<string, unknown> = {}) {
    return {
      gameType: GameType.Private,
      gameMode: GameMode.FFA,
      gameMap: GameMapType.World,
      gameMapSize: GameMapSize.Normal,
      difficulty: Difficulty.Medium,
      donateGold: true,
      donateTroops: true,
      disableNPCs: false,
      nations: "disabled",
      bots: 0,
      infiniteGold: false,
      infiniteTroops: false,
      instantBuild: false,
      waterNukes: false,
      randomSpawn: false,
      ...overrides,
    } as any;
  }

  it("attaches per-viewer rivals on start and suppresses them when anonymizeNames is active", async () => {
    vi.mocked(fetchMatchRivalries).mockResolvedValue({
      "pub-a": [
        {
          opponentPublicId: "pub-b",
          opponentName: "Bob",
          standing: "nemesis",
          matchesTogether: 3,
          eliminationsByMe: 1,
          eliminationsByThem: 2,
          clashes: 4,
          betrayalsByMe: 0,
          betrayalsByThem: 1,
          revengeKills: 0,
          lastSeenAt: new Date().toISOString(),
        },
      ],
    });

    const game = new GameServer(
      "rivgame1",
      makeMockLogger(),
      Date.now(),
      makeValidConfig({ anonymizeNames: false }),
    );

    const clientA = makeFakeClient("aaaa1111", "pub-a", "Alice");
    const clientB = makeFakeClient("bbbb2222", "pub-b", "Bob");
    game.activeClients.push(clientA, clientB);
    (game as any).allClients.set(clientA.clientID, clientA);
    (game as any).allClients.set(clientB.clientID, clientB);

    game.prestart();
    await Promise.resolve();
    await Promise.resolve();
    game.start();

    const sentToA = clientA.ws.send.mock.calls
      .map((call: any[]) => JSON.parse(call[0]))
      .find((msg: any) => msg.type === "start");
    expect(sentToA).toBeDefined();
    expect(sentToA.rivals).toHaveLength(1);
    expect(sentToA.rivals[0]).toMatchObject({
      opponentClientID: "bbbb2222",
      standing: "nemesis",
    });

    // Now verify anonymizeNames suppresses rival identity leaks.
    const anonGame = new GameServer(
      "rivgame2",
      makeMockLogger(),
      Date.now(),
      makeValidConfig({ anonymizeNames: true }),
    );

    const anonA = makeFakeClient("aaaa1111", "pub-a", "Alice");
    const anonB = makeFakeClient("bbbb2222", "pub-b", "Bob");
    anonGame.activeClients.push(anonA, anonB);
    (anonGame as any).allClients.set(anonA.clientID, anonA);
    (anonGame as any).allClients.set(anonB.clientID, anonB);

    anonGame.prestart();
    await Promise.resolve();
    await Promise.resolve();
    anonGame.start();

    const sentToAnonA = anonA.ws.send.mock.calls
      .map((call: any[]) => JSON.parse(call[0]))
      .find((msg: any) => msg.type === "start");
    expect(sentToAnonA).toBeDefined();
    expect(sentToAnonA.rivals).toBeUndefined();

    void game.end();
    void anonGame.end();
  });

  it("reports consensus headToHead outcomes at match end", () => {
    vi.mocked(reportMatchRivalries).mockReset();

    const game = new GameServer(
      "rivgame3",
      makeMockLogger(),
      Date.now(),
      makeValidConfig(),
    );

    const clientA = makeFakeClient("aaaa1111", "pub-a", "Alice");
    const clientB = makeFakeClient("bbbb2222", "pub-b", "Bob");
    game.activeClients.push(clientA, clientB);
    (game as any).allClients.set(clientA.clientID, clientA);
    (game as any).allClients.set(clientB.clientID, clientB);
    game.start();

    const winnerMsg = {
      type: "winner" as const,
      winner: ["player", "aaaa1111"] as ["player", string],
      allPlayersStats: {},
      headToHead: [
        {
          actorClientID: "aaaa1111",
          targetClientID: "bbbb2222",
          eliminations: 1,
          clashes: 2,
          betrayals: 0,
        },
      ],
    };

    (game as any).handleWinner(clientA, winnerMsg);
    (game as any).handleWinner(clientB, winnerMsg);

    expect(reportMatchRivalries).toHaveBeenCalledTimes(1);
    expect(reportMatchRivalries).toHaveBeenCalledWith({
      gameId: "rivgame3",
      participants: [
        { publicId: "pub-a", username: "Alice" },
        { publicId: "pub-b", username: "Bob" },
      ],
      pairs: [
        {
          actorPublicId: "pub-a",
          targetPublicId: "pub-b",
          eliminations: 1,
          clashes: 2,
          betrayals: 0,
        },
      ],
    });

    void game.end();
  });
});
