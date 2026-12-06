export function showSponsorRecovery({ client, status, now = Date.now }) {
  status.querySelector('.pending-recovery')?.remove();
  const pending = client.pending?.();
  if (!pending) return;
  const recovery = document.createElement('div');
  recovery.className = 'pending-recovery';
  const hash = document.createElement('p');
  hash.textContent = pending.stale
    ? `El intento ${pending.hash} pertenece a otro contrato o no puede vincularse a esta acción (${pending.contractId ?? 'contrato desconocido'} · ${pending.method ?? 'acción desconocida'}). No se confirmará ni reenviará.`
    : `Intento pendiente: ${pending.hash} · ${pending.method ?? 'acción desconocida'}`;
  const check = document.createElement('button');
  check.type = 'button';
  check.textContent = 'Consultar el mismo hash';
  const discard = document.createElement('button');
  discard.type = 'button';
  discard.textContent = 'Descartar intento vencido (no reenvía)';
  discard.hidden = true;
  check.hidden = Boolean(pending.stale);
  const forget = document.createElement('button');
  forget.type = 'button';
  forget.textContent = 'Olvidar intento anterior';
  forget.hidden = !pending.stale;
  forget.addEventListener('click', () => {
    try {
      const result = client.forgetStalePending();
      status.prepend(document.createTextNode(`Intento anterior ${result.hash} olvidado; no se envió ninguna transacción. `));
      recovery.remove();
    } catch (error) {
      status.prepend(document.createTextNode(`${error instanceof Error ? error.message : String(error)} `));
    }
  });
  check.addEventListener('click', async () => {
    check.disabled = true;
    discard.hidden = true;
    try {
      const result = await client.checkPending();
      if (result.status === 'confirmed') status.prepend(document.createTextNode(`Transacción ${result.hash} confirmada. `));
      else if (result.status === 'rejected') status.prepend(document.createTextNode(`Transacción ${result.hash} rechazada por Testnet. `));
      else if (result.status === 'not_found') {
        status.prepend(document.createTextNode(`Testnet todavía no encuentra ${result.hash}. `));
        discard.hidden = now() <= pending.expiresAt;
      } else status.prepend(document.createTextNode(`Estado de ${result.hash}: desconocido. `));
      if (!client.pending()) recovery.remove();
    } catch (error) {
      status.prepend(document.createTextNode(`${error instanceof Error ? error.message : String(error)} `));
    } finally {
      check.disabled = false;
    }
  });
  discard.addEventListener('click', async () => {
    try {
      const result = await client.discardStalePending();
      status.prepend(document.createTextNode(`Intento vencido ${result.hash} descartado; no se envió ninguna transacción. `));
      recovery.remove();
    } catch (error) {
      status.prepend(document.createTextNode(`${error instanceof Error ? error.message : String(error)} `));
    }
  });
  recovery.append(hash, check, discard, forget);
  status.append(recovery);
}

export async function prepareNextRound({ client, account, config, button, status, onPrepared, random = Math.random, now = Date.now }) {
  button.disabled = true;
  status.textContent = 'Consultando el saldo del contrato…';
  try {
    const balance = await client.balance(account);
    const available = BigInt(balance?.available ?? 0);
    if (available < BigInt(config.prize)) {
      status.textContent = 'Aprobá el uso de 100 XLM en Varial…';
      await client.send({ type: 'approve' }, account);
      status.textContent = 'Firmá el fondeo de 100 XLM en Varial…';
      await client.send({ type: 'fund' }, account);
    }
    const catalogId = Math.floor(random() * 30) + 1;
    const deadline = Math.floor(now() / 1000) + 30 * 60;
    status.textContent = 'Firmá la apertura de la ronda en Varial…';
    const opened = await client.send({ type: 'openRound', catalogId, invited: account, deadline }, account);
    const round = await client.findOpenRound(account);
    const id = round?.id ?? opened?.roundId ?? '—';
    const updated = await client.balance(account);
    onPrepared({ catalogId, id, balance: updated, config });
    status.textContent = `Ronda de catálogo ${catalogId} abierta · ID ${id} · saldo disponible ${formatXlm(updated?.available ?? 0)} XLM · saldo del contrato ${formatXlm(updated?.token_balance ?? 0)} XLM.`;
    const link = document.createElement('a');
    link.href = `https://stellar.expert/explorer/testnet/contract/${config.contractId}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Ver contrato en Stellar Expert';
    status.append(' ', link);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    status.textContent = /InvalidAction|simulación/i.test(message)
      ? 'Ya hay una ronda abierta: jugala o esperá a que venza (30 minutos) para abrir otra.'
      : message;
    showSponsorRecovery({ client, status, now });
  } finally {
    button.disabled = false;
  }
}

function formatXlm(value) {
  return (Number(value) / 10_000_000).toLocaleString('es-CR', { maximumFractionDigits: 7 });
}
