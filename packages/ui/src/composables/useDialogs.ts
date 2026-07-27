import { ref } from 'vue';
import { t } from '../i18n/index.js';
import type { ActionRequest, ConfirmRequest, PromptRequest } from '../dialogs/types.js';

export type AskConfirm = (
  message: string,
  opts?: Omit<ConfirmRequest, 'message'>,
) => Promise<boolean>;

export type AskPrompt = (
  opts: PromptRequest,
) => Promise<string | null>;

export type AskAction = (
  message: string,
  opts: Omit<ActionRequest, 'message'>,
) => Promise<string | null>;

/**
 * Shared modal dialogs for web + desktop UI.
 * Prefer this over window.confirm/prompt so Tauri/webview stay consistent.
 */
export function useDialogs() {
  const confirmOpen = ref(false);
  const confirmReq = ref<ConfirmRequest | null>(null);
  let confirmResolve: ((ok: boolean) => void) | null = null;

  const promptOpen = ref(false);
  const promptReq = ref<PromptRequest | null>(null);
  let promptResolve: ((value: string | null) => void) | null = null;

  const actionOpen = ref(false);
  const actionReq = ref<ActionRequest | null>(null);
  let actionResolve: ((id: string | null) => void) | null = null;

  function confirm(
    message: string,
    opts: Omit<ConfirmRequest, 'message'> = {},
  ): Promise<boolean> {
    return new Promise((resolve) => {
      confirmResolve?.(false);
      confirmResolve = resolve;
      confirmReq.value = {
        message,
        title: opts.title ?? t('Confirm'),
        okLabel: opts.okLabel ?? t('OK'),
        cancelLabel: opts.cancelLabel ?? t('Cancel'),
        icon: opts.icon ?? (opts.danger ? 'delete' : 'info'),
        danger: opts.danger,
      };
      confirmOpen.value = true;
      document.body.classList.add('dialog');
    });
  }

  function answerConfirm(ok: boolean) {
    confirmOpen.value = false;
    confirmReq.value = null;
    document.body.classList.remove('dialog');
    const r = confirmResolve;
    confirmResolve = null;
    r?.(ok);
  }

  function prompt(opts: PromptRequest): Promise<string | null> {
    return new Promise((resolve) => {
      promptResolve?.(null);
      promptResolve = resolve;
      promptReq.value = opts;
      promptOpen.value = true;
      document.body.classList.add('dialog');
    });
  }

  function answerPrompt(value: string | null) {
    promptOpen.value = false;
    promptReq.value = null;
    document.body.classList.remove('dialog');
    const r = promptResolve;
    promptResolve = null;
    r?.(value);
  }

  /** Pred-style `pickAction`: message + a row of custom buttons (Skip/Rename/Replace…). */
  function pickAction(
    message: string,
    opts: Omit<ActionRequest, 'message'>,
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const actions = opts.actions.filter((a) => a?.id);
      if (!actions.length) {
        resolve(null);
        return;
      }
      actionResolve?.(null);
      actionResolve = resolve;
      actionReq.value = {
        message,
        title: opts.title ?? t('Choose'),
        icon: opts.icon ?? 'info',
        actions,
      };
      actionOpen.value = true;
      document.body.classList.add('dialog');
    });
  }

  function answerAction(id: string | null) {
    actionOpen.value = false;
    actionReq.value = null;
    document.body.classList.remove('dialog');
    const r = actionResolve;
    actionResolve = null;
    r?.(id);
  }

  return {
    confirmOpen,
    confirmReq,
    promptOpen,
    promptReq,
    actionOpen,
    actionReq,
    confirm,
    prompt,
    pickAction,
    answerConfirm,
    answerPrompt,
    answerAction,
  };
}
