import { div } from 'gpui-kit';
import { Button, v_flex } from 'gpui-base';

// Keep the scroll handle on the sheet: its children are the navigation targets.
export function sheet(t, narrow) {
  return v_flex().size_full().max_w(840).min_w(0).bg(t.background)
    .text_color(t.foreground).text_size(14).p(narrow ? 6 : 12).gap(narrow ? 4 : 8);
}

export function card(t, narrow) {
  return v_flex().min_w(0).flex_none().border_1().border_color(t.border).bg(t.chrome)
    .rounded(4).p(narrow ? 4 : 9).gap(narrow ? 3 : 5);
}

export const sectionLabel = (value, t) => div().text_size(11).text_color(t.muted).child(value);
export const heading = value => div().text_size(20).font_semibold().child(value);
export const numberText = value => div().font_family('JetBrains Mono').child(value);

// Style the existing element, not its input semantics. Some camp commands must
// remain clickable to explain a rejection, whereas native buttons may be disabled.
export function commandControl(el, command, label, dispatch, t, { kind = 'secondary', disabled = false, muted = false } = {}) {
  el.self_start().text_size(13);
  if (kind === 'link') {
    el.px(2).py(1).text_color(t.foreground);
    if (!label.endsWith('›')) label += ' ›';
  } else {
    const solid = kind === 'primary' && !disabled;
    el.px(7).py(2).rounded(4).border_1().border_color(t.border).bg(solid ? t.solid : t.background)
      .text_color(disabled || muted ? t.muted : solid ? t.solid_foreground : t.foreground);
  }
  if (!disabled) el.cursor_pointer().on_click((_event, click) => click.spawn(async task => {
    await dispatch(command);
    task.notify();
  }));
  return el.child(label);
}

export function commandLink(command, label, dispatch, t, selected = false) {
  const link = commandControl(div().id(command), command, selected ? `✓ ${label}` : label, dispatch, t, { kind: 'link' });
  return selected ? link.text_color(t.accent) : link;
}

export function focusButton(command, label, dispatch, t, kind = 'secondary', disabled = false) {
  const el = Button.new(command).tab_index(0).disabled(disabled).accessibility_label(label)
    .focus(node => kind === 'link' ? node.bg(t.background).underline() : node.border_color(t.accent));
  return commandControl(el, command, label, dispatch, t, { kind, disabled });
}
