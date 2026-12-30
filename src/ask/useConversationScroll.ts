import { useLayoutEffect, useRef, useState } from "react";

type Position = { top: number; pinned: boolean };

export function useConversationScroll(
  thread: string | undefined,
  content: string,
  visible: boolean,
  hasContent: boolean,
) {
  const ref = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, Position>());
  const active = useRef<string | undefined>(undefined);
  const lastContent = useRef("");
  const wasVisible = useRef(false);
  const restoring = useRef(true);
  const pinned = useRef(true);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const key = thread ?? "new";

  useLayoutEffect(() => {
    if (active.current !== key) {
      active.current = key;
      pinned.current = positions.current.get(key)?.pinned ?? true;
      restoring.current = true;
      lastContent.current = "";
      setHasNewMessages(false);
    }
    const element = ref.current;
    if (!visible || !element) {
      wasVisible.current = false;
      return;
    }
    const changed = content !== lastContent.current;
    const initial = restoring.current;
    if (hasContent && (restoring.current || !wasVisible.current)) {
      element.scrollTop = pinned.current
        ? element.scrollHeight
        : (positions.current.get(key)?.top ?? 0);
      restoring.current = false;
    } else if (changed && pinned.current) {
      element.scrollTop = element.scrollHeight;
    }
    if (changed && !pinned.current && !initial) setHasNewMessages(true);
    if (!restoring.current)
      positions.current.set(key, {
        top: element.scrollTop,
        pinned: pinned.current,
      });
    lastContent.current = content;
    wasVisible.current = true;
  }, [key, content, visible, hasContent]);

  function onScroll() {
    const element = ref.current;
    if (!element || !visible || !element.clientHeight || restoring.current)
      return;
    pinned.current =
      element.scrollHeight - element.clientHeight - element.scrollTop <= 64;
    positions.current.set(key, {
      top: element.scrollTop,
      pinned: pinned.current,
    });
    if (pinned.current) setHasNewMessages(false);
  }
  function jumpToLatest() {
    pinned.current = true;
    setHasNewMessages(false);
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
    positions.current.set(key, { top: element?.scrollTop ?? 0, pinned: true });
  }
  return { ref, onScroll, jumpToLatest, hasNewMessages };
}
