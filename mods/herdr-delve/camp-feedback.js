import { campRejectionTarget, pendingInterventionText } from './camp-view.js';
import { ladderCells } from './ladder.js';
import { cellTitle } from './scene-results.js';

export function modifierUnlockHint(state, game) {
  if (state.modifiersUnlocked === true) return '';
  const first = ladderCells(game.content.table, game.content.areas)[0];
  return state.cleared.includes(first) ? '' : `通關「${cellTitle(game, first)}」後開放`;
}

// Resolve the initiating row before applying the command: a purchase moves the
// next available rank, a removal changes the selection, and a release removes its row.
export function campReceipt(input, state, game) {
  const colon = input.indexOf(':');
  const op = colon < 0 ? input : input.slice(0, colon), value = input.slice(colon + 1);
  let row = input, index, species;
  if (op === 'setCarry' || op === 'setMods') {
    const before = op === 'setCarry' ? state.carry.map(String) : state.modifiers || [];
    const after = value ? value.split(',') : [];
    const changed = campRejectionTarget(state, op === 'setCarry' ? 'carry' : 'mods', { what: input })
      ?? before.find(id => !after.includes(id));
    row = `${op}:${changed ?? ''}`;
  } else if (op === 'buyTalent') row += `:${state.talents?.[value] || 0}`;
  else if (op === 'release') {
    index = state.storage.findIndex(ind => ind.id === Number(value));
    species = state.storage[index]?.sp;
  } else if (!['setCell', 'keep', 'releaseBatch'].includes(op)) return null;
  // A run can end while its rejection is still visible in another tab.
  const reason = op === 'setCell' && state.run?.cell === value ? '這是本局的格子。'
    : op === 'setMods' ? modifierUnlockHint(state, game) : '';
  return { input, row, index, species, phase: 'pending', reason };
}

export function feedbackAt(game, row, now, success, knownReason) {
  const receipt = game.runtime.campReceipt;
  if (receipt?.row !== row) return '';
  if (receipt.phase === 'pending') return pendingInterventionText(receipt.input);
  if (receipt.phase === 'rejected') {
    const rejection = game.rejection;
    return rejection && rejection.until > now ? `✕ ${receipt.reason || knownReason || rejection.why}` : '';
  }
  return `✓ ${success}`;
}
