import type { FormEvent } from "react";

export type CatalogEditorElement = HTMLElement & { __submitAsync?: () => Promise<boolean> };

/** Local actions and the tour footer await the same validated save operation. */
export function bindCatalogForm(form: HTMLFormElement | null,
  submit: (event: FormEvent<HTMLFormElement>) => Promise<boolean | void>, onSaved?: () => void) {
  if (!form) return;
  (form as CatalogEditorElement).__submitAsync = async () => {
    if (!form.reportValidity()) return false;
    const result = await submit({ preventDefault() {}, currentTarget: form } as FormEvent<HTMLFormElement>);
    if (result === false) return false;
    form.removeAttribute("data-editor-dirty");
    onSaved?.();
    return true;
  };
}

export function submitCatalogForm(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  void (event.currentTarget as CatalogEditorElement).__submitAsync?.();
}
