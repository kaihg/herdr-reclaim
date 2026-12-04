export const modifierLabels = { noScroll: '無回城卷', halfSupply: '補給減半', fewerActive: '少一隻上場', noCapture: '不捕捉', soloCarry: '只帶一隻' };
export const lastCarry = '至少留一隻。先加入另一隻，再移出這隻。';
export const carriedRelease = '這隻已選為下一局帶出，不能放生。';

const addCarry = { label: '加入帶出' };
const removeCarry = { label: '移出帶出' };
const removeLast = { label: '移出帶出', reason: lastCarry };
const addWhenFull = { label: '加入帶出（已滿）', reason: '帶出已滿，先移出一隻。', note: '' };

export function carryOption(picked, count, limit) {
  if (picked) return count === 1 ? removeLast : removeCarry;
  return count >= limit ? addWhenFull : addCarry;
}

export function modifierConflict(selected, proposed, entries) {
  for (const code of proposed) {
    const conflict = proposed.find(other => other !== code && entries[other].group === entries[code].group);
    if (!conflict) continue;
    const remove = selected.includes(conflict) ? conflict : selected.includes(code) ? code : null;
    if (remove) return `${modifierLabels[code]}與${modifierLabels[conflict]}不能一起選；請先移除${modifierLabels[remove]}。`;
    return `${modifierLabels[code]}與${modifierLabels[conflict]}不能一起選。`;
  }
  return '';
}

// QuickJS does not necessarily ship Intl.NumberFormat.
export const amountText = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function talentCostReason(state, node, text) {
  const currency = node.currency - (state.currency || 0);
  if (currency > 0) return `還差 ${amountText(currency)} 貨幣。`;
  if (node.material) {
    const missing = node.amount - (state.mats?.[node.material] || 0);
    if (missing > 0) return `還差 ${amountText(missing)} ${text(node.material)}。`;
  }
  const gems = node.gems - (state.mats?.R || 0);
  return gems > 0 ? `還差 ${amountText(gems)} ${text('R')}。` : '';
}

export function hasBuyableTalent(state, { table, text }) {
  for (const branch in table.talents) {
    const node = table.talents[branch][state.talents?.[branch] || 0];
    if (node && !talentCostReason(state, node, text)) return true;
  }
  return false;
}
