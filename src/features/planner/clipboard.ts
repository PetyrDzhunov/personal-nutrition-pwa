/**
 * Копира текст в клипборда. Първо опитва modern API, после класически fallback.
 * Връща "manual", ако браузърът не позволи автоматично копиране — тогава UI
 * показва текста за ръчно копиране.
 */
export type CopyResult = "copied" | "manual";

export async function copyTextToClipboard(text: string): Promise<CopyResult> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return "copied";
    } catch {
      // Продължаваме към fallback-а.
    }
  }

  if (typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.setAttribute("aria-hidden", "true");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const copied = document.execCommand("copy");
      if (copied) {
        return "copied";
      }
    } catch {
      // Ще върнем "manual" и потребителят ще копира текста ръчно.
    } finally {
      textarea.remove();
    }
  }

  return "manual";
}
