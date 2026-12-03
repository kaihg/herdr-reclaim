// 遭遇結束才寫回隊伍；捕捉換下舊夥伴時，同一位置最後加入的才是現役個體。
export function currentAlly(run, index) {
  const units = run.cur?.units;
  if (units) for (let i = units.length - 1; i >= 0; i--) {
    if (units[i].side === 'ally' && units[i].member === index) return units[i];
  }
  return run.team[index];
}

export function healthText({ hp, maxHp }) {
  return hp <= 0 ? '倒下' : hp * 2 <= maxHp ? '重傷' : '血量充足';
}

// The bar uses the simulation's fractional HP; only its accompanying number is rounded.
export function hpRatio({ hp, maxHp }) {
  return Math.max(0, Math.min(1, hp / maxHp));
}

export function hpText({ hp, maxHp }) {
  const remaining = hp > 0 ? Math.max(1, Math.round(hp)) : 0;
  return `血量 ${remaining}／${Math.round(maxHp)}`;
}

export function stepText(run, area, text) {
  const gate = run.cur?.units?.find(unit => unit.side === 'enemy' && unit.gatekeeper);
  if (gate) return `守門者：${text(gate.sp)}`;
  if (!run.complete && !run.cur && !run.supply && run.step === area.steps) {
    return `已走 ${run.step - 1} 步，下一步是守門者`;
  }
  return `第 ${run.step}／${area.steps} 步`;
}

const detailsCommand = 'toggleDetails';

export function sceneDetailsButton(view, button) {
  return button(detailsCommand, view.sceneDetails ? '收合詳細資料' : '路線與詳細資料 ›');
}

export function scenePageCommand(view, command) {
  if (command !== detailsCommand) return false;
  if (view.part !== 'status' && !view.campPage && !view.journal) view.sceneDetails = !view.sceneDetails;
  return true;
}
