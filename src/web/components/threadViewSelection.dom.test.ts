/**
 * ★이 파일은 ThreadView 의 "드래그 선택 보존" 계약을 잠근다★ (Chat 과 같은 결함·같은 처방).
 *   스레드 창도 innerHTML 전면 재작성이라, 드래그 중 재렌더가 선택을 파괴한다.
 *   계약: ①선택 중이면 재렌더 skip  ②선택이 풀리면 미뤘던 렌더가 곧 일어난다(타이머)
 *   ③스레드가 바뀌면 선택 중이어도 그린다(다른 대화를 그대로 두는 게 더 나쁘다)
 *
 * (아래는 threadViewScroll.dom.test.ts 의 하네스를 그대로 재사용 — 같은 목킹 규약)

 * ThreadView 스크롤 유지 — DOM 회귀 테스트.
 *   증상(2026-08-01, GD 리포트): 1:1 스레드에서 위로 스크롤해 이전 보고를 읽는 중에도
 *   폴링 재렌더마다 무조건 바닥으로 끌려 내려감 (구현이 재렌더 후 scrollTop=scrollHeight 고정).
 *   기대: 바닥 근처일 때만 stick, 위에서 읽는 중이면 위치 보존.
 *
 *   happy-dom 은 레이아웃이 없어 scrollHeight 를 "메시지 노드 수 × 500px" getter 로 주입한다 —
 *   innerHTML 재작성 순간에 scrollHeight 가 변하는 실제 브라우저 타이밍(캡처는 옛 높이,
 *   적용은 새 높이)을 그대로 재현하기 위해서다.
 */
import { describe, expect, test, beforeAll, afterAll, afterEach } from "bun:test";
import { Window } from "happy-dom";

afterEach(() => {
  const b = (globalThis as { document?: Document }).document?.body;
  if (b) b.innerHTML = "";
});

// ★여기서 심은 전역은 여기서 걷는다★ (inboxRefined.dom.test.ts 와 동일 규약 — bun test 는
//   파일들을 한 프로세스에서 돌리므로 되돌리지 않으면 뒤에 도는 서버 테스트가 오염된다.)
const installedGlobals: string[] = [];
const savedGlobals: Record<string, unknown> = {};

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  // 다른 DOM 테스트 파일이 먼저 window 를 심었을 수 있다 — 있으면 재사용, 없는 global 만 보강.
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
  // happy-dom 20.9 워크어라운드(inboxAudit.dom.test.ts 와 동일): SelectorParser 가 querySelector
  // 마다 `new this.window.SyntaxError(...)` 를 즉시 생성하는데 Window 에 SyntaxError 가 없어
  // "undefined is not a constructor" 로 터진다 → 표준 SyntaxError 를 심는다.
  (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
});

afterAll(() => {
  const g = globalThis as Record<string, unknown>;
  for (const k of installedGlobals) g[k] = savedGlobals[k];
});

const MSG_PX = 500; // 메시지 1개당 가상 높이
const VIEWPORT_PX = 400;

/** happy-dom 레이아웃 부재 보완: scrollHeight = 자식 수 × MSG_PX (innerHTML 재작성 시 자동 반영). */
function mockMetrics(el: HTMLElement): void {
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    get: () => el.children.length * MSG_PX,
  });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => VIEWPORT_PX });
}

function msg(id: string, body: string) {
  return {
    id,
    thread_id: "th-scroll",
    from_agent_id: "lisa",
    to_agent_id: "user",
    type: "dm",
    body,
    source: "agent" as const,
    hop_count: 0,
    in_reply_to: null,
    read_at: null,
    delivery_status: "delivered" as const,
    retry_count: 0,
    expires_at: null,
    priority: "normal" as const,
    dedupe_key: null,
    created_at: "2026-08-01 04:00:00",
  };
}

const thread = {
  id: "th-scroll",
  title: "scroll test",
  kind: "dm" as const,
  participants: ["user", "lisa"],
  moderator_agent_id: null,
  status: "open" as const,
  state: "active",
  round_no: 0,
  last_message_at: null,
  opened_by: "user",
  opened_at: "2026-08-01 04:00:00",
  closed_at: null,
};


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setSelection(anchor: Node | null): void {
  const win = globalThis.window as unknown as { getSelection: () => unknown };
  win.getSelection = () =>
    anchor === null
      ? { isCollapsed: true, rangeCount: 0, anchorNode: null, focusNode: null, toString: () => "" }
      : { isCollapsed: false, rangeCount: 1, anchorNode: anchor, focusNode: anchor, toString: () => "선택한 텍스트" };
}

describe("ThreadView 드래그 선택 보존", () => {
  test("선택 중 재렌더 skip → 선택 풀리면 렌더 재개 · 스레드 전환은 예외", async () => {
    const { store } = await import("../store");
    const { renderThreadView } = await import("./ThreadView");

    const root = document.createElement("div");
    document.body.appendChild(root);
    const st = store.getState();
    const prevSelected = store.getState().selectedThreadId;
    const prevThreads = store.getState().threads;
    const prevThreadMessages = store.getState().threadMessages;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    try {
      const other = { ...thread, id: "th-other", title: "다른 스레드" };
      st.setThreads([thread as never, other as never]);
      st.setThreadMessages("th-scroll", [msg("m1", "**첫** 보고"), msg("m2", "둘째 보고")] as never);
      st.setThreadMessages("th-other", [msg("o1", "다른 대화")] as never);
      setSelection(null);
      renderThreadView(root);
      st.selectThread("th-scroll");

      const body = root.querySelector<HTMLElement>("#thread-msgs")!;
      expect(body.children.length).toBe(2);

      // ① 선택 중 → 새 메시지가 와도 재렌더 skip(마커 생존 = innerHTML 유지)
      body.children[0]!.setAttribute("data-marker", "selecting");
      setSelection(body.children[0]!);
      st.setThreadMessages("th-scroll", [msg("m1", "첫 보고"), msg("m2", "둘째 보고"), msg("m3", "새 보고")] as never);
      expect(body.querySelector("[data-marker]")).not.toBeNull(); // ★선택이 살아남는다★
      expect(body.children.length).toBe(2); // 새 메시지는 아직 안 그려짐(의도)

      // ② 선택 해제 → 재확인 타이머가 곧 그린다(400ms 주기)
      setSelection(null);
      await sleep(700);
      expect(body.querySelector("[data-marker]")).toBeNull(); // 렌더 재개
      expect(body.children.length).toBe(3); // 미뤘던 새 메시지가 나타난다

      // ③ 스레드 전환은 선택 중이어도 그린다(다른 대화를 그대로 두면 더 나쁘다)
      const body2 = root.querySelector<HTMLElement>("#thread-msgs")!;
      body2.children[0]!.setAttribute("data-marker", "switching");
      setSelection(body2.children[0]!);
      st.selectThread("th-other");
      const body3 = root.querySelector<HTMLElement>("#thread-msgs")!;
      expect(body3.querySelector("[data-marker]")).toBeNull(); // 새 스레드로 그려졌다
      expect(body3.children.length).toBe(1);
    } finally {
      setSelection(null);
      globalThis.fetch = prevFetch;
      st.setThreads(prevThreads as never);
      st.setThreadMessages("th-scroll", [] as never);
      (st as unknown as { threadMessages: unknown }).threadMessages = prevThreadMessages;
      st.selectThread(prevSelected as never);
      root.remove();
    }
  }, 20_000);
});
