/**
 * Chat(1:1 대화창) ★드래그 선택 보존★ — DOM 회귀 테스트.
 *
 *   팀장 리포트(2026-08-02): 1:1 대화에서 드래그해 복사하려 하면 선택이 풀리거나,
 *   선택하지 않은 앞부분까지 선택됐다.
 *   원인: Chat 이 1.5초 폴링마다 `wrap.innerHTML = …` 로 목록 전체를 다시 만든다 →
 *     선택이 걸려 있던 노드가 파괴된다(선택 풀림). 말풍선이 인라인 마크다운으로 자식 노드
 *     여러 개가 된 뒤로는 anchor 가 컨테이너 시작점으로 떨어져 앞부분까지 잡히기도 했다.
 *
 *   가드하는 계약:
 *     ① 컨테이너 안에서 선택 중이면 폴링 재렌더를 ★건너뛴다★(선택이 살아남는다)
 *     ② 선택이 풀리면 ★미뤘던 재렌더가 곧 일어난다★(새 메시지가 영구히 안 뜨는 일 없게)
 *   fetch 는 전부 목킹 — 실서버로 나가면 안 된다.
 */
import { describe, expect, test, beforeAll, afterAll, afterEach } from "bun:test";
import { Window } from "happy-dom";

afterEach(() => {
  const b = (globalThis as { document?: Document }).document?.body;
  if (b) b.innerHTML = "";
});

const installedGlobals: string[] = [];
const savedGlobals: Record<string, unknown> = {};
let prevFetch: typeof fetch;

const MSGS = [
  { id: "c1", thread_id: "dm-user-lisa", from_agent_id: "lisa", to_agent_id: "user", type: "dm", body: "**보고** 1 <b>x</b>", source: "agent", hop_count: 0, in_reply_to: null, read_at: null, delivery_status: "delivered", retry_count: 0, expires_at: null, priority: "normal", dedupe_key: null, created_at: "2026-08-01 04:00:00" },
  { id: "c2", thread_id: "dm-user-lisa", from_agent_id: "lisa", to_agent_id: "user", type: "dm", body: "보고 2", source: "agent", hop_count: 0, in_reply_to: null, read_at: null, delivery_status: "delivered", retry_count: 0, expires_at: null, priority: "normal", dedupe_key: null, created_at: "2026-08-01 04:01:00" },
];

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  const win = (g.window as Window | undefined) ?? new Window();
  for (const [k, v] of [
    ["window", win],
    ["document", win.document],
    ["MutationObserver", win.MutationObserver],
  ] as const) {
    if (!g[k]) {
      savedGlobals[k] = g[k];
      installedGlobals.push(k);
      g[k] = v;
    }
  }
  // happy-dom 20.9 워크어라운드 (inboxAudit.dom.test.ts 참조): querySelector 가 window.SyntaxError 요구.
  (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;

  // fetch 전면 목킹: threads 조회 = 고정 메시지, inbox 전송 = 성공. (Bun 전역 Response 사용 —
  // happy-dom Response 를 심으면 뒤에 도는 서버 테스트가 오염된다, inboxRefined 교훈.)
  prevFetch = globalThis.fetch;
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u.includes("/threads/")) {
      return new Response(JSON.stringify({ messages: MSGS }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (u.includes("/inbox")) {
      return new Response(JSON.stringify({ ok: true, message: { thread_id: "dm-user-lisa" } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = prevFetch;
  const g = globalThis as Record<string, unknown>;
  for (const k of installedGlobals) g[k] = savedGlobals[k];
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** window.getSelection 을 갈아 "드래그 중" 상태를 만든다. anchor 를 wrap 안 노드로 준다. */
function setSelection(anchor: Node | null): void {
  const win = globalThis.window as unknown as { getSelection: () => unknown };
  win.getSelection = () =>
    anchor === null
      ? { isCollapsed: true, rangeCount: 0, anchorNode: null, focusNode: null, toString: () => "" }
      : { isCollapsed: false, rangeCount: 1, anchorNode: anchor, focusNode: anchor, toString: () => "선택한 텍스트" };
}

describe("Chat(1:1) 드래그 선택 보존", () => {
  test("선택 중엔 폴링 재렌더를 건너뛰고, 선택이 풀리면 미뤘던 렌더가 일어난다", async () => {
    const { store } = await import("../store");
    const { renderChat } = await import("./Chat");

    const st = store.getState();
    const prevMainView = store.getState().mainView;
    const prevAgents = store.getState().agents;
    const prevAgent = store.getState().selectedAgentId;

    const root = document.createElement("div");
    document.body.appendChild(root);

    try {
      st.setAgents([
        {
          id: "lisa", display_name: "Lisa", role: "PM", runtime: "claude_channel",
          status_provider: "claude_tmux", tmux_session: null, telegram_bot_username: null,
          workspace_path: "/tmp/x", persona_file: "SOUL.md", moderator_eligible: false, avatar_emoji: "🤖",
        } as never,
      ]);
      st.setMainView("chat" as never);
      st.selectAgent("lisa");
      setSelection(null); // 시작은 선택 없음
      renderChat(root);
      await sleep(80);

      const wrap = root.querySelector<HTMLElement>("#chat-msgs")!;
      expect(wrap.children.length).toBe(2);

      // ── ① 선택 중 → 재렌더 건너뜀 (마커가 살아있으면 innerHTML 이 안 바뀐 것) ──
      wrap.children[0]!.setAttribute("data-marker", "while-selecting");
      setSelection(wrap.children[0]!); // 첫 말풍선 안을 드래그한 상태
      await sleep(1700); // 폴링 1틱 이상
      expect(wrap.querySelector("[data-marker]")).not.toBeNull(); // ★선택이 살아남는다★
      expect(wrap.children.length).toBe(2);

      // ── ② 선택 해제 → 미뤘던 재렌더가 일어난다(마커 사라짐 = innerHTML 재작성됨) ──
      setSelection(null);
      await sleep(1700);
      expect(wrap.querySelector("[data-marker]")).toBeNull(); // ★렌더가 재개된다★
      expect(wrap.children.length).toBe(2);

      // ── ③ 다른 영역 선택은 재렌더를 막지 않는다 ──
      const outside = document.createElement("div");
      document.body.appendChild(outside);
      wrap.children[0]!.setAttribute("data-marker", "outside-selection");
      setSelection(outside);
      await sleep(1700);
      expect(wrap.querySelector("[data-marker]")).toBeNull(); // 막히지 않았다
      outside.remove();

      // ── ④ 선택 중이어도 ★내 전송★ 은 즉시 그린다(내 말풍선이 안 보이면 더 나쁘다) ──
      setSelection(wrap.children[0]!);
      const input = root.querySelector<HTMLInputElement>("#chat-input")!;
      const form = root.querySelector<HTMLFormElement>("#chat-form")!;
      input.value = "지시 하나";
      const EventCtor = (globalThis.window as unknown as { Event: typeof Event }).Event;
      form.dispatchEvent(new EventCtor("submit", { bubbles: true, cancelable: true }));
      expect(wrap.children.length).toBe(3); // forceStick 경로는 가드를 통과한다
    } finally {
      setSelection(null);
      st.setMainView(prevMainView as never);
      st.selectAgent(prevAgent);
      st.setAgents(prevAgents as never);
      root.remove();
    }
  }, 20_000);
});
