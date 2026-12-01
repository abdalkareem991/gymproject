const t = (key, fallback) => window.smartGymTranslations?.[document.documentElement.lang]?.[key] || fallback;
const params = new URLSearchParams(window.location.search);
const paymentId = params.get('payment_id');

function setReceiptText(selector, value) {
  const node = document.querySelector(selector);
  if (node) node.textContent = value || '\u2014';
}

function formatReceiptDate(value) {
  const date = window.parseApiDate?.(value);
  if (!date) return '-';
  return new Intl.DateTimeFormat(document.documentElement.lang, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date);
}

async function loadReceipt() {
  const errorBox = document.querySelector('#receipt-error');
  if (!paymentId || !/^\d+$/.test(paymentId)) {
    errorBox.hidden = false;
    errorBox.textContent = t('receiptUnavailable', 'A valid completed payment is required to view this receipt.');
    return;
  }

  try {
    const response = await window.apiClient(`api/member/receipt.php?payment_id=${encodeURIComponent(paymentId)}`);
    const receipt = response.data?.receipt;
    if (!receipt) {
      throw new Error(t('receiptUnavailable', 'A valid completed payment is required to view this receipt.'));
    }

    setReceiptText('#receipt-number', receipt.receipt_number);
    setReceiptText('#receipt-member', receipt.full_name);
    setReceiptText('#receipt-date', formatReceiptDate(receipt.paid_at));
    setReceiptText('#receipt-plan', receipt.plan_name || t('receiptMembershipPayment', 'Membership payment'));
    setReceiptText('#receipt-type', t('receiptMembershipPayment', 'Membership payment'));
    setReceiptText('#receipt-line-amount', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);
    setReceiptText('#receipt-total', `${Number(receipt.amount).toFixed(2)} ${receipt.currency}`);

    const isCardPayment = receipt.method === 'CARD';
    const method = isCardPayment
      ? t('receiptCard', 'Credit card')
      : receipt.method === 'BANK_TRANSFER'
        ? t('bankTransfer', 'Bank transfer')
        : t('cash', 'Cash');
    setReceiptText('#receipt-method', method);
    setReceiptText(
      '#receipt-request-type',
      receipt.payment_type === 'SUBSCRIPTION'
        ? t('receiptMembershipRequest', 'Membership subscription')
        : receipt.payment_type || '\u2014',
    );
    setReceiptText(
      '#receipt-card-details',
      isCardPayment && receipt.card_last4
        ? `${receipt.card_brand || 'CARD'} \u2022\u2022\u2022\u2022 ${receipt.card_last4}`
        : '\u2014',
    );
    setReceiptText('#receipt-reference', receipt.transaction_reference || `PAY-${receipt.id}`);
    setReceiptText('#receipt-status', t('receiptPaid', 'PAID'));

    const simulationNote = document.querySelector('#receipt-simulation-note');
    if (simulationNote && isCardPayment) {
      simulationNote.hidden = false;
      simulationNote.textContent = t(
        'receiptSimulationNote',
        'Simulated card transaction. No real funds were charged.',
      );
    }
  } catch (error) {
    errorBox.hidden = false;
    errorBox.textContent = error.message;
  }
}

document.querySelector('#print-receipt').addEventListener('click', () => window.print());
loadReceipt();
