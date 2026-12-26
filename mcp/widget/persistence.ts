import type { Receipt } from "./state";
export type StateHost = {
  getHostCapabilities(): { viewState?: { readOnly?: boolean } } | undefined;
  getHostContext(): { viewState?: unknown } | undefined;
  setViewState(state: Record<string, unknown>): Promise<unknown>;
};
export type OpenAiHost = {
  widgetState?: unknown;
  setWidgetState?: (state: Receipt) => void;
  toolResponseMetadata?: unknown;
  toolOutput?: unknown;
};
export function receiptPersistence(
  app: StateHost,
  openAI: () => OpenAiHost | undefined,
) {
  return {
    read(): unknown[] {
      return [app.getHostContext()?.viewState, openAI()?.widgetState];
    },
    async save(receipt: Receipt) {
      const capability = app.getHostCapabilities()?.viewState;
      if (capability && !capability.readOnly) {
        try {
          await app.setViewState({ ...receipt });
          return;
        } catch {
          /* Fall back without changing the already confirmed outcome. */
        }
      }
      // ChatGPT compatibility persistence is synchronous. No localStorage or
      // model-context update carries this state, especially not approval tickets.
      openAI()?.setWidgetState?.(receipt);
    },
  };
}
