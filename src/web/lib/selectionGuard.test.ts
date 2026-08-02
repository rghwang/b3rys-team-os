// selectionGuard 단위 테스트 — "드래그 중이면 재렌더를 건너뛴다" 판정 규칙의 회귀 가드.
//   (1:1 대화에서 드래그 복사가 1.5초마다 풀리고, 선택 안 한 앞부분까지 잡히던 문제)
import { describe, expect, test } from "bun:test";
import { hasActiveSelectionInside, type SelectionLike } from "./selectionGuard";

/** happy-dom 없이도 도는 최소 노드 스텁 — contains 관계만 흉내낸다. */
function el(children: any[] = []): any {
  const node: any = {
    _children: children,
    contains(n: any): boolean {
      if (n === node) return true;
      return node._children.some((c: any) => c === n || (c.contains ? c.contains(n) : false));
    },
  };
  return node;
}

const sel = (over: Partial<SelectionLike> = {}): SelectionLike => ({
  isCollapsed: false,
  rangeCount: 1,
  anchorNode: null,
  focusNode: null,
  toString: () => "선택된 텍스트",
  ...over,
});

describe("hasActiveSelectionInside", () => {
  test("컨테이너 안에서 범위 선택 중이면 true (= 재렌더 건너뛴다)", () => {
    const child = el();
    const wrap = el([child]);
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: child, focusNode: child }))).toBe(true);
  });

  test("캐럿만 있으면(collapsed) false — 클릭만 한 상태는 막지 않는다", () => {
    const child = el();
    const wrap = el([child]);
    expect(hasActiveSelectionInside(wrap, sel({ isCollapsed: true, anchorNode: child, focusNode: child }))).toBe(false);
  });

  test("선택 문자열이 공백뿐이면 false — 드래그 실패를 선택으로 보지 않는다", () => {
    const child = el();
    const wrap = el([child]);
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: child, toString: () => "   \n " }))).toBe(false);
  });

  test("rangeCount 0 이면 false", () => {
    const child = el();
    const wrap = el([child]);
    expect(hasActiveSelectionInside(wrap, sel({ rangeCount: 0, anchorNode: child }))).toBe(false);
  });

  test("다른 영역의 선택은 이 목록을 막지 않는다", () => {
    const outside = el();
    const wrap = el([el()]);
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: outside, focusNode: outside }))).toBe(false);
  });

  test("목록 안에서 시작해 밖으로 끌고 나간 선택도 true (사용자에겐 같은 '선택 풀림')", () => {
    const inside = el();
    const outside = el();
    const wrap = el([inside]);
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: inside, focusNode: outside }))).toBe(true);
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: outside, focusNode: inside }))).toBe(true);
  });

  test("컨테이너 자신이 anchor 여도 true", () => {
    const wrap = el();
    expect(hasActiveSelectionInside(wrap, sel({ anchorNode: wrap, focusNode: wrap }))).toBe(true);
  });

  test("el·selection 이 없으면 false (재렌더를 막지 않는다 — 기본은 그리는 쪽)", () => {
    expect(hasActiveSelectionInside(null, sel())).toBe(false);
    expect(hasActiveSelectionInside(el(), null)).toBe(false);
    expect(hasActiveSelectionInside(undefined, undefined)).toBe(false);
  });
});
