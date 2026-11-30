const t = (key, fallback) => window.smartGymTranslations?.[document.documentElement.lang]?.[key] || fallback;
const params = new URLSearchParams(window.location.search);
const paymentId = params.get('payment_id');
const text = (selector, value) => { const node = document.querySelector(selector); if (node) node.textContent = value || '—'; };

function formatReceiptDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(document.documentElement.lang, {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`${value.replace(' ', 'T')}Z`));
}

async function loadReceipt() {
  const errorBox = document.querySelector('#receipt-error');
  if (params.get('test') === '1') {
    let receipt;
    try {
      receipt = JSON.parse(sessionStorage.getItem('pu-test-receipt') || 'null');
      sessionStorage.removeItem('pu-test-receipt');
    } catch {
      receipt = null;
    }
    if (!receipt) {
      errorBox.hidden = false;
      errorBox.textContent = t('receiptTestExpired', 'The test receipt preview has expired. Start the test flow again.');
      return;
    }
    document.querySelector('#receipt-paper').classList.add('is-test-receipt');
    document.querySelector('#receipt-test-watermark').hidden = false;
    document.querySelector('#receipt-official-label').textContent = t('receiptTestLabel', 'TEST RECEIPT — NOT A PAYMENT');
    document.querySelector('#receipt-paid-stamp').textContent = t('receiptTestOnly', 'TEST ONLY');
    document.querySelector('#receipt-footer-main').textContent = t('receiptTestFooter', 'Test preview only. No card was verified or charged, and no payment was saved.');
    text('#receipt-number', receipt.receipt_number);
    text('#receipt-member', receipt.full_name);
    text('#receipt-date', formatReceiptDate(receipt.paid_at));
    text('#receipt-plan', receipt.plan_name);
    text('#receipt-type', t('receiptMembershipPayment', 'Membership payment'));
    text('#receipt-line-amount', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);
    text('#receipt-total', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);
    text('#receipt-method', t('receiptTestCard', 'Test card (not charged)'));
    text('#receipt-request-type', t('receiptMembershipRequest', 'Membership subscription'));
    text('#receipt-card-details', receipt.card_last4 ? `${receipt.card_brand || 'VISA'} •••• ${receipt.card_last4}` : '—');
    text('#receipt-reference', receipt.transaction_reference);
    text('#receipt-status', t('receiptTestNotPaid', 'TEST — NOT PAID'));
    return;
  }
  if (!paymentId || !/^\d+$/.test(paymentId)) {
    errorBox.hidden = false;
    errorBox.textContent = t('receiptUnavailable', 'A valid completed payment is required to view this receipt.');
    return;
  }
  try {
    const response = await window.apiClient(`api/member/receipt.php?payment_id=${encodeURIComponent(paymentId)}`);
    const receipt = response.data?.receipt;
    if (!receipt) throw new Error(t('receiptUnavailable', 'A valid completed payment is required to view this receipt.'));
    text('#receipt-number', receipt.receipt_number);
    text('#receipt-member', receipt.full_name);
    text('#receipt-date', formatReceiptDate(receipt.paid_at));
    text('#receipt-plan', receipt.plan_name || t('receiptMembershipPayment', 'Membership payment'));
    text('#receipt-type', t('receiptMembershipPayment', 'Membership payment'));
    text('#receipt-line-amount', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);
    text('#receipt-total', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);
    const method = receipt.method === 'CARD' ? t('receiptCard', 'Credit card') : receipt.method === 'BANK_TRANSFER' ? t('bankTransfer', 'Bank transfer') : t('cash', 'Cash');
    text('#receipt-method', method);
    text('#receipt-request-type', receipt.payment_type === 'SUBSCRIPTION' ? t('receiptMembershipRequest', 'Membership subscription') : receipt.payment_type || '—');
    text('#receipt-card-details', receipt.method === 'CARD' && receipt.card_last4 ? `${receipt.card_brand || 'CARD'} •••• ${receipt.card_last4}` : '—');
    text('#receipt-reference', receipt.transaction_reference || `PAY-${receipt.id}`);
    text('#receipt-status', t('receiptPaid', 'PAID'));
  } catch (error) {
    errorBox.hidden = false;
    errorBox.textContent = error.message;
  }
}

document.querySelector('#print-receipt').addEventListener('click', () => window.print());
loadReceipt();
