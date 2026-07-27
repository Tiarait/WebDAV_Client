export interface PromptRequest {
  title: string;
  message?: string;
  defaultValue?: string;
  okLabel?: string;
  cancelLabel?: string;
  icon?: string;
}

export interface ConfirmRequest {
  title?: string;
  message: string;
  okLabel?: string;
  cancelLabel?: string;
  icon?: string;
  danger?: boolean;
}

export interface DialogAction {
  id: string;
  label: string;
  primary?: boolean;
}

export interface ActionRequest {
  title?: string;
  message: string;
  icon?: string;
  actions: DialogAction[];
}
