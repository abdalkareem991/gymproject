const notice = document.querySelector('#notice');
let csrfToken = '';
let refreshTimer;
let membershipState = null;
let membershipLoaded = false;
let availablePlans = [];
let selectedCheckoutPlan = null;
let currentPaymentReference = null;
let classReminderScheduler = null;
const t = (key, fallback) => window.smartGymTranslations?.[document.documentElement.lang]?.[key] || fallback;
const $ = (selector) => document.querySelector(selector);
function setNotice(text) { notice.textContent = text; notice.classList.toggle('show', Boolean(text)); }
async function getJson(url, options = {}) { const result = await window.apiClient(url, options); return { ...(result.data || {}), message: result.message }; }
function formatDate(value) { const date=window.parseApiDate?.(value); if(!date)return '—'; return new Intl.DateTimeFormat(document.documentElement.lang==='ar'?'ar-JO':'en-GB',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(date); }
function safeDateTime(value) { const date=window.parseApiDate?.(value); return date ? new Intl.DateTimeFormat(document.documentElement.lang==='ar'?'ar-JO':'en-GB',{weekday:'short',day:'2-digit',month:'2-digit',year:'numeric',hour:'numeric',minute:'2-digit'}).format(date) : '—'; }
function empty(container, text) { const p=document.createElement('p'); p.className='muted'; p.textContent=text; container.replaceChildren(p); }
function translatedPlan(name){return name==='Monthly Starter'?t('monthlyName',name):name==='3 Months Bundle'?t('quarterName',name):name==='Annual VIP'?t('annualName',name):name;}
function translatedType(name){const value=(name||'').toLowerCase();return value.includes('crossfit')?t('crossfitTitle','CrossFit'):value.includes('hiit')?t('hiitTitle','HIIT & Cardio'):value.includes('boxing')?t('boxingTitle','Combat Boxing'):value.includes('yoga')?t('yogaTitle','Power Yoga'):name;}
function openCardPayment(plan){
 selectedCheckoutPlan=plan;
 try{currentPaymentReference=sessionStorage.getItem(`pu-card-payment-reference-${plan.id}`);}catch{currentPaymentReference=null;}
 $('#checkout-plan-name').textContent=translatedPlan(plan.title);
 $('#checkout-plan-duration').textContent=`${plan.duration_days} ${t('days','days')}`;
 $('#checkout-plan-amount').textContent=`${Number(plan.price).toFixed(2)} ${plan.currency}`;
 $('#card-payment-dialog-message').textContent='';
 $('#card-payment-confirm').disabled=false;
 $('#card-payment-confirm').textContent=t('memberConfirmCardPayment','Confirm payment');
 $('#payment-at-reception').hidden=false;$('#card-details-form').hidden=false;$('.card-preview').hidden=false;
 $('#card-preview-number').textContent='\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022';
 $('#card-preview-holder').textContent=t('memberCardHolderPlaceholder','CARDHOLDER NAME');
 $('#card-preview-expiry').textContent='MM/YY';$('#card-details-form').reset();$('#card-payment-dialog').showModal();
}
function detectCardBrand(digits){
 if(digits.startsWith('4'))return 'VISA';
 if(/^5[1-5]/.test(digits)||/^2(2[2-9]|[3-6]\d|7[01]|720)/.test(digits))return 'MASTERCARD';
 if(/^6(?:011|5)/.test(digits))return 'DISCOVER';
 return 'CARD';
}
function cardFieldsValid(){
 const number=$('#card-number').value.replace(/\D/g,'');
 const holder=$('#card-holder').value.trim();
 const month=Number($('#card-expiry-month').value);
 const year=Number($('#card-expiry-year').value);
 const cvv=$('#card-cvv').value.trim();
 const expiry=new Date();expiry.setFullYear(year,month,0);expiry.setHours(23,59,59,999);
 return number.length===16&&holder.length>=2&&month>=1&&month<=12
  &&year>=new Date().getFullYear()&&expiry>=new Date()&&/^\d{3,4}$/.test(cvv);
}
function clearCardEntry(){
 $('#card-details-form').reset();
 $('#card-number').value='';
 $('#card-cvv').value='';
 $('#card-holder').value='';
 $('#card-preview-number').textContent='\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022';
 $('#card-preview-holder').textContent=t('memberCardHolderPlaceholder','CARDHOLDER NAME');
 $('#card-preview-expiry').textContent='MM/YY';
}
function renderBookings(bookings) {
 const list=$('#booking-list'); list.replaceChildren();
 if(!bookings.length){empty(list,t('memberNoBookings','No booked classes yet. Browse the schedule to reserve a seat.'));return;}
 for(const item of bookings){const card=document.createElement('article');card.className='booking-card';const title=document.createElement('h3');title.textContent=item.title;const type=document.createElement('span');type.className='promo-badge';type.textContent=translatedType(item.class_type);const meta=document.createElement('p');meta.className='booking-meta';meta.textContent=`${item.trainer_first_name} ${item.trainer_last_name} · ${safeDateTime(item.starts_at)}`;const state=document.createElement('p');state.className='booking-meta';state.textContent=item.booking_status==='ATTENDED'?t('memberAttended','Attended'):item.booking_status==='CANCELLED'?t('memberCancelled','Cancelled'):t('memberBooked','Booked');card.append(type,title,meta,state);if(item.booking_status==='BOOKED'&&window.parseApiDate?.(item.starts_at)>new Date()){const button=document.createElement('button');button.className='secondary-button';button.textContent=t('memberCancelBooking','Cancel booking');button.addEventListener('click',async()=>{if(!window.confirm(t('memberConfirmCancel','Cancel this class booking?')))return;button.disabled=true;try{await getJson('api/classes/cancel-booking.php',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({class_id:item.class_id})});await loadDashboard();}catch(error){setNotice(error.message);button.disabled=false;}});card.append(button);}list.append(card);}
}
function renderPayments(payments){const body=$('#payment-list');body.replaceChildren();if(!payments.length){const row=body.insertRow();const cell=row.insertCell();cell.colSpan=7;cell.className='muted';cell.textContent=t('memberNoPayments','No payments recorded yet.');return;}for(const pay of payments){const row=body.insertRow();const method=pay.method==='CASH'?t('staffCash','Cash'):pay.method==='CARD'?t('staffCard','Card'):pay.method==='BANK_TRANSFER'?t('bankTransfer','Bank transfer'):pay.method;const state=pay.status==='COMPLETED'?t('paymentCompleted','Paid'):pay.status==='REFUNDED'?t('paymentRefunded','Refunded'):t('paymentVoided','Voided');[pay.id,translatedPlan(pay.plan_name)||'—',`${Number(pay.amount).toFixed(2)} ${pay.currency}`,method,formatDate(pay.paid_at),state].forEach(value=>row.insertCell().textContent=String(value));const receiptCell=row.insertCell();if(pay.status==='COMPLETED'){const receipt=document.createElement('a');receipt.className='secondary-button';receipt.href=`payment-receipt.html?payment_id=${encodeURIComponent(pay.id)}`;receipt.target='_blank';receipt.rel='noopener';receipt.textContent=t('memberReceiptAction','Receipt');receiptCell.append(receipt);}}}
function renderPlanOptions(){
 const section=$('#plans'),nav=$('#member-plans-nav'),list=$('#plan-list');
 const active=membershipLoaded&&membershipState&&['ACTIVE','EXPIRING'].includes(String(membershipState.status).toUpperCase());
 const pending=membershipLoaded&&membershipState&&String(membershipState.status).toUpperCase()==='PENDING';
 section.hidden=!membershipLoaded||active;
 nav.hidden=!membershipLoaded||active;
 list.replaceChildren();
 if(!membershipLoaded||active)return;
 if(pending){const message=document.createElement('p');message.className='muted';message.textContent=t('memberPendingMembershipNotice','Your membership request is being reviewed. Plan purchases are unavailable until it is resolved.');const cancel=document.createElement('button');cancel.className='secondary-button';cancel.textContent=t('memberCancelRequest','Cancel membership request');cancel.addEventListener('click',async()=>{if(!window.confirm(t('memberConfirmCancelRequest','Cancel your pending membership request?')))return;cancel.disabled=true;try{const result=await getJson('api/member/cancel-request.php',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({membership_id:membershipState.id})});setNotice(result.message);await loadDashboard();}catch(error){setNotice(error.message);cancel.disabled=false;}});list.replaceChildren(message,cancel);return;}
 if(!availablePlans.length){empty(list,t('memberNoPlans','No membership plans are available.'));return;}
 for(const plan of availablePlans){
  const card=document.createElement('article');card.className='plan-card';
  if(plan.promo_label){const badge=document.createElement('span');badge.className='promo-badge';badge.textContent=t('memberFreeMonth','FREE MONTH OFFER');card.append(badge);}
  const title=document.createElement('h3');title.textContent=translatedPlan(plan.title);
  const price=document.createElement('div');price.className='plan-price';
  if(plan.original_price){const old=document.createElement('del');old.textContent=`${plan.original_price} ${plan.currency}`;price.append(old);}
  const amount=document.createElement('strong');amount.textContent=`${Number(plan.price).toFixed(0)} ${plan.currency}`;price.append(amount);
  const duration=document.createElement('p');duration.className='booking-meta';duration.textContent=`${plan.duration_days} ${t('days','days')}`;
  const details=document.createElement('p');details.className='plan-description';
  const featureKeys=plan.duration_days===30?['monthlyFeature1','monthlyFeature2','monthlyFeature3','monthlyFeature4']:plan.duration_days===90?['quarterFeature1','quarterFeature2','quarterFeature3','quarterFeature4']:plan.duration_days===365?['annualFeature1','annualFeature2','annualFeature3','annualFeature4']:[];
  details.textContent=featureKeys.length?featureKeys.map(key=>t(key,'')).filter(Boolean).join(' · '):(plan.description||plan.includes_info||'');
  const actions=document.createElement('div');actions.className='plan-payment-actions';
  const reception=document.createElement('button');reception.className='secondary-button';reception.textContent=t('memberPayAtReception','Request plan · pay at reception');
  reception.addEventListener('click',()=>submitPlanRequest(plan.id,'RECEPTION',reception));
  const cardButton=document.createElement('button');cardButton.className='primary-button';cardButton.textContent=t('memberPayByCard','Pay by card');cardButton.setAttribute('aria-haspopup','dialog');
  cardButton.addEventListener('click',()=>openCardPayment(plan));
  actions.append(reception,cardButton);card.append(title,price,duration,details,actions);list.append(card);
 }
}
async function submitPlanRequest(planId,paymentMethod,button){
 button.disabled=true;
 try{
  const result=await getJson('api/member/renew.php',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({plan_id:planId,payment_method:paymentMethod})});
  setNotice(result.message);await loadDashboard();
 }catch(error){setNotice(error.message);button.disabled=false;}
}
async function submitSimulatedCardPayment(button){
 if(!selectedCheckoutPlan)return;
 if(!cardFieldsValid()){
  $('#card-payment-dialog-message').textContent=t('memberCardFieldsInvalid','Enter a 16-digit card number, cardholder name, valid expiry date, and 3- or 4-digit security code.');
  return;
 }
 const digits=$('#card-number').value.replace(/\D/g,'');
 if(!currentPaymentReference){
  const randomPart=window.crypto?.randomUUID?.().replaceAll('-','').toUpperCase()
   || `${Date.now()}${Math.random().toString(16).slice(2)}`.toUpperCase();
  currentPaymentReference=`PU-${randomPart}`;
  try{sessionStorage.setItem(`pu-card-payment-reference-${selectedCheckoutPlan.id}`,currentPaymentReference);}catch{}
 }
 button.disabled=true;
 $('#card-payment-dialog-message').textContent=t('memberPaymentProcessing','Recording payment...');
 try{
  const result=await getJson('api/member/simulated-payment.php',{
   method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},
   body:JSON.stringify({
    plan_id:selectedCheckoutPlan.id,
    card_last4:digits.slice(-4),
    card_brand:detectCardBrand(digits),
    transaction_ref:currentPaymentReference
   })
  });
  try{sessionStorage.removeItem(`pu-card-payment-reference-${selectedCheckoutPlan.id}`);}catch{}
  $('#card-payment-dialog').close();
  window.location.assign(`payment-receipt.html?payment_id=${encodeURIComponent(result.payment_id)}`);
 }catch(error){clearCardEntry();$('#card-payment-dialog-message').textContent=error.message;button.disabled=false;}
}
$('#close-card-dialog').addEventListener('click',()=>$('#card-payment-dialog').close());
for(let month=1;month<=12;month++)$('#card-expiry-month').add(new Option(String(month).padStart(2,'0'),String(month).padStart(2,'0')));
for(let year=new Date().getFullYear();year<=new Date().getFullYear()+14;year++)$('#card-expiry-year').add(new Option(String(year),String(year)));
$('#card-number').addEventListener('input',event=>{
 const digits=event.target.value.replace(/\D/g,'').slice(0,16);
 event.target.value=digits.match(/.{1,4}/g)?.join(' ')||'';
 $('#card-preview-number').textContent=digits
  ?digits.replace(/\d(?=\d{4})/g,'\u2022').replace(/(.{4})/g,'$1 ').trim()
  :'\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022';
});
$('#card-holder').addEventListener('input',event=>{event.target.value=event.target.value.toUpperCase();$('#card-preview-holder').textContent=event.target.value.trim()||t('memberCardHolderPlaceholder','CARDHOLDER NAME');});
$('#card-expiry-month').addEventListener('change',()=>{$('#card-preview-expiry').textContent=`${$('#card-expiry-month').value||'MM'}/${($('#card-expiry-year').value||'YY').slice(-2)}`;});
$('#card-expiry-year').addEventListener('change',()=>{$('#card-preview-expiry').textContent=`${$('#card-expiry-month').value||'MM'}/${($('#card-expiry-year').value||'YY').slice(-2)}`;});
$('#card-payment-confirm').addEventListener('click',()=>submitSimulatedCardPayment($('#card-payment-confirm')));
$('#payment-at-reception').addEventListener('click',()=>{const plan=selectedCheckoutPlan;$('#card-payment-dialog').close();if(plan)submitPlanRequest(plan.id,'RECEPTION',$('#payment-at-reception'));});
$('#card-payment-dialog').addEventListener('close',()=>{
 clearCardEntry();currentPaymentReference=null;
 $('#card-payment-confirm').disabled=false;
});
async function loadDashboard(){const data=await getJson('api/member/dashboard.php');availablePlans=data.plans||[];const user=data.user;$('#greeting').textContent=`${t('memberWelcome','Welcome back')}, ${user.first_name}`;$('#welcome').textContent=`${user.first_name} ${user.last_name}`;$('#member-avatar').textContent=(user.first_name||'M').slice(0,1).toUpperCase();const m=data.membership;membershipState=m;membershipLoaded=true;renderPlanOptions();const chip=$('#member-status'),status=$('#plan-status');if(!m){chip.textContent=t('memberNoMembership','NO MEMBERSHIP');chip.className='member-chip inactive';$('#plan-name').textContent=t('memberNoCurrentPlan','No current membership');$('#plan-description').textContent=t('memberChoosePlan','Choose a plan below and submit a request.');$('#days-remaining').textContent='0';status.textContent=t('inactive','INACTIVE');status.className='status inactive';$('#starts-on').textContent='—';$('#ends-on').textContent='—';$('#progress-bar').style.width='0%';}else{const s=String(m.status).toUpperCase();const label=t(`membershipStatus${s}`,s);chip.textContent=label;chip.className=`member-chip ${s.toLowerCase()}`;status.textContent=label;status.className=`status ${s.toLowerCase()}`;$('#plan-name').textContent=m.plan_name;$('#plan-description').textContent=m.plan_description||t('memberPlanReady','Your membership details.');$('#days-remaining').textContent=m.days_remaining;$('#starts-on').textContent=formatDate(m.starts_on);$('#ends-on').textContent=formatDate(m.ends_on);const total=Math.max(1,Math.ceil((Date.parse(`${m.ends_on}T00:00:00Z`)-Date.parse(`${m.starts_on}T00:00:00Z`))/86400000)+1);const elapsed=Math.max(0,total-m.days_remaining);$('#progress-bar').style.width=`${Math.min(100,elapsed/total*100)}%`;}
$('#upcoming-bookings').textContent=data.activity?.upcoming_bookings||0;$('#attended-sessions').textContent=data.activity?.attended_sessions||0;renderBookings(data.bookings||[]);classReminderScheduler?.update(data.bookings||[]);renderPayments(data.payments||[]);}
async function start(){try{const session=await getJson('api/auth/session.php');csrfToken=session.csrf_token;if(!session.user){window.navigateWithLoader('login.html');return;}if(session.user.role!=='MEMBER'){window.navigateWithLoader(session.user.role==='ADMIN'?'admin.html':session.user.role==='TRAINER'?'trainer.html':'staff.html');return;}classReminderScheduler ||= window.createClassReminderScheduler?.({userId:session.user.id,role:'member'})||null;await loadDashboard();window.updateProfileTrigger?.(session.user);clearTimeout(refreshTimer);refreshTimer=setTimeout(start,60000);}catch(error){setNotice(error.message);}finally{document.querySelector('[data-skeleton-screen]')?.classList.add('is-hidden');document.querySelector('[data-skeleton-screen]')?.setAttribute('aria-hidden','true');}}
$('#logout').addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;try{await getJson('api/auth/logout.php',{method:'POST',headers:{'X-CSRF-Token':csrfToken}});window.navigateWithLoader('login.html');}catch(error){setNotice(error.message);button.disabled=false;}});
window.addEventListener('smart-gym-language-change',()=>{loadDashboard().catch(error=>setNotice(error.message));});
window.addEventListener('plus-ultra-profile-updated',event=>{const user=event.detail?.profile;if(!user)return;const name=String(user.full_name||'').trim().split(/\s+/);const firstName=user.first_name||name[0]||'';const lastName=user.last_name||name.slice(1).join(' ');$('#greeting').textContent=`${t('memberWelcome','Welcome back')}, ${firstName}`,$('#welcome').textContent=`${firstName} ${lastName}`.trim();});
start();
