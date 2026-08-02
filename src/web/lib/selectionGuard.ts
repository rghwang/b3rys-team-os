// selectionGuard — 폴링 재렌더가 ★사용자가 드래그 중인 선택★ 을 파괴하지 않게 한다 (단일 출처).
//
//   문제(팀장 리포트 2026-08-02): 1:1 대화에서 드래그해 복사하려 하면 선택이 풀리거나,
//   선택하지 않은 앞부분까지 선택됐다.
//   원인: Chat 이 1.5초마다 폴링해서 `wrap.innerHTML = …` 로 ★목록 전체를 다시 만든다.★
//     · 선택이 걸려 있던 텍스트 노드가 사라지면 selection 이 collapse 된다 → "선택이 풀린다"
//     · 말풍선이 인라인 마크다운 렌더로 text·<strong>·<code>·<a> ★여러 자식 노드★ 가 된 뒤로는,
//       anchor 노드가 교체되면 anchor 가 컨테이너 시작점으로 떨어져 → "앞부분까지 선택된다"
//   즉 근본 원인은 ★전면 재작성★ 이고, 노드를 쪼갠 렌더링은 증상을 드러낸 쪽이다
//   (렌더링을 되돌리면 별표 원문 노출 문제가 되돌아온다 — 그건 답이 아니다).
//
//   규칙: ★컨테이너 안에 비어있지 않은 선택이 있으면 그 사이클의 재렌더를 건너뛴다.★
//   선택이 풀리면 다음 사이클에 그린다(보류분은 호출부가 기억한다).
//   같은 계열 선례가 이 폴더에 있다 — scrollStick(재렌더가 스크롤 위치를 깨던 문제).
//
//   레이아웃·전역에 의존하지 않도록 Selection 을 ★인자로 받는다★(happy-dom 테스트 가능).

/** Selection 에서 우리가 쓰는 최소 모양. 실제 DOM Selection 도 이 모양을 만족한다. */
export interface SelectionLike {
  isCollapsed: boolean;
  rangeCount: number;
  anchorNode: Node | null;
  focusNode: Node | null;
  toString(): string;
}

/** el 이 node 를 품고 있나(자기 자신 포함). el.contains 가 없으면 false(보수적). */
function containsNode(el: Element | null | undefined, node: Node | null): boolean {
  if (!el || !node) return false;
  try {
    return el === node || el.contains(node);
  } catch {
    return false; // 다른 문서 트리 등 — 판단 불가면 "안에 없다" 로 본다
  }
}

/**
 * ★이 컨테이너 안에서 사용자가 실제로 뭔가를 선택해 두었나.★
 *
 * true 인 조건(전부 만족):
 *   · selection 이 존재하고 collapsed 가 아니다(= 캐럿만 있는 게 아니라 범위가 있다)
 *   · 선택한 문자열이 비어 있지 않다(공백만 있는 선택은 무시 — 드래그 실패로 본다)
 *   · anchor 또는 focus 가 이 컨테이너 안에 있다(다른 영역의 선택은 이 목록과 무관하다)
 *
 * anchor·focus 중 ★하나라도★ 안에 있으면 true 로 본다 — 목록 안에서 시작해 밖으로 끌고
 * 나간 선택도 재렌더로 파괴되면 사용자 입장에선 똑같이 "선택이 풀렸다" 이기 때문이다.
 */
export function hasActiveSelectionInside(
  el: Element | null | undefined,
  selection: SelectionLike | null | undefined,
): boolean {
  if (!el || !selection) return false;
  if (selection.isCollapsed) return false;
  if (selection.rangeCount === 0) return false;
  if (selection.toString().trim() === "") return false;
  return containsNode(el, selection.anchorNode) || containsNode(el, selection.focusNode);
}

/** 브라우저에서 쓰는 기본 진입점 — 전역 Selection 을 읽어 위 판정을 그대로 적용한다. */
export function isSelectingInside(el: Element | null | undefined): boolean {
  const sel = typeof window !== "undefined" && typeof window.getSelection === "function"
    ? window.getSelection()
    : null;
  return hasActiveSelectionInside(el, sel as SelectionLike | null);
}
