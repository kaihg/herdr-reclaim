import { amountText } from './camp-options.js';

export const branchNames = { team: '隊伍', supply: '補給', catch: '捕捉', storage: '倉庫', power: '戰力' };

export function talentEffect(node) {
  switch (node.effect) {
    case 'carry': return '可多帶出一隻個體';
    case 'scroll': return '出發時多一張回城卷';
    case 'regen': return '每步多回復 5% 血量';
    case 'catch': return '提高捕捉成功率';
    case 'insight': return '看穿尋常特質';
    case 'storage': return `倉庫上限增加 ${amountText(node.capacity)} 隻`;
    case 'hp': case 'atk': case 'spd': case 'all': {
      const stat = { hp: '血量', atk: '攻擊', spd: '速度', all: '三項能力' }[node.effect];
      return `全隊${stat}增加 ${Math.round(node.bonus * 100)}%`;
    }
    default: return node.effect;
  }
}

export function talentPrice(node, text) {
  let price = `需 ${amountText(node.currency)} 貨幣`;
  if (node.material) price += `、${text(node.material)} ${amountText(node.amount)}`;
  if (node.gems) price += `、${text('R')} ${amountText(node.gems)}`;
  return price;
}

// Each branch is an alternative purchase. Never add their costs together.
export function materialNeeds(state, table, code) {
  const needs = [];
  for (const branch in branchNames) {
    const node = table.talents[branch][state.talents?.[branch] || 0];
    if (!node) continue;
    const amount = code === table.materials.rare ? node.gems : code === node.material ? node.amount : 0;
    if (amount) needs.push({ branch, amount, missing: Math.max(0, amount - (state.mats?.[code] || 0)) });
  }
  return needs;
}
