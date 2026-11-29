const messages = {
  details: "상세 설명 작성 중",
  questions: "문제 생성 중",
  evaluations: "답안 채점 중",
  path: "학습 경로 생성 중",
};

export function createAiLoading() {
  let dialog;
  let status;
  let description;
  let cancel;

  return async function withAiLoading(action, run, statusUrl) {
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "ai-loading";
      dialog.setAttribute("aria-labelledby", "ai-loading-title");
      dialog.setAttribute("aria-describedby", "ai-loading-description");
      dialog.addEventListener("cancel", (event) => event.preventDefault());
      const spinner = document.createElement("div");
      spinner.className = "ai-loading-spinner";
      spinner.setAttribute("aria-hidden", "true");
      status = document.createElement("h2");
      status.id = "ai-loading-title";
      status.tabIndex = -1;
      description = document.createElement("p");
      description.id = "ai-loading-description";
      cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "대기 취소";
      dialog.append(spinner, status, description, cancel);
      document.body.append(dialog);
    }
    const title = messages[action] ?? "처리 중";
    status.textContent = title;
    description.textContent = "";
    const operation = new AbortController();
    cancel.hidden = true;
    cancel.onclick = () => operation.abort();
    let finished = false;
    let timer;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const response = await fetch(statusUrl, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const state = await response.json();
        if (!finished) {
          const waiting =
            state.queueState?.waiting > 0 && state.queueState.active === 0;
          cancel.hidden = !waiting;
          status.textContent = waiting ? "대기 중" : title;
          description.textContent = waiting
            ? "작업 순서가 되면 자동으로 시작합니다."
            : "";
        }
      } catch {
        /* Keep the operation alive during a status polling failure. */
      } finally {
        if (!finished) timer = setTimeout(poll, 1500);
      }
    };
    if (statusUrl) timer = setTimeout(poll, 500);
    dialog.showModal();
    status.focus();
    try {
      return await run(operation.signal);
    } catch (error) {
      if (operation.signal.aborted) throw new Error("AI 작업을 취소했습니다.");
      throw error;
    } finally {
      finished = true;
      clearTimeout(timer);
      controller.abort();
      cancel.onclick = null;
      dialog.close();
    }
  };
}
