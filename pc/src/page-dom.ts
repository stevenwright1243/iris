// Small helpers for building the settings window's page. Text is always set
// with `textContent` (or an input's `value`), never as HTML, so a name from
// the tailnet or the settings file can't add anything to the page.

/** The element in index.html with this id (it throws if the page lacks it). */
export const byId = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`index.html has no element with the id "${id}"`);
  }
  return found;
};

/** A new element with its text (and class, if given). */
export const element = (tag: string, text: string, className?: string) => {
  const made = document.createElement(tag);
  made.textContent = text;
  if (className) {
    made.className = className;
  }
  return made;
};

/** A button with its label, and what a click does. */
export const button = (label: string, onClick: () => void) => {
  const made = document.createElement('button');
  made.textContent = label;
  made.addEventListener('click', onClick);
  return made;
};

/**
 * A labelled text box: the label's words above the box. `id` lets a redraw
 * of the page find the box again, to give it back the keyboard; `onInput`
 * is handed the text each time it changes.
 */
export const textBox = (
  id: string,
  label: string,
  value: string,
  onInput: (text: string) => void,
  placeholder = '',
) => {
  const box = document.createElement('input');
  box.type = 'text';
  box.id = id;
  box.value = value;
  box.placeholder = placeholder;
  box.spellcheck = false;
  box.addEventListener('input', () => onInput(box.value));
  const wrapper = element('label', label, 'field');
  wrapper.append(box);
  return wrapper;
};
