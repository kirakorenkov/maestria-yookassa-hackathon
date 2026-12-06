import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newSession, runAgent } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { sendEstimate, respondEstimate, estimateConsent, syncEstimateConsent } from './estimate-consent.mjs';
import { converse } from './conversation.mjs';
import { openOperationStore } from './operations.mjs';
const session=()=>newSession(structuredClone(scenarios.find(item=>item.key==='no-reply')));
const request=(s,decision='accepted')=>{const c=estimateConsent(s);return{decision,version:c.version,total:c.total,estimateMessageId:c.messageId};};

test('мастер отправляет текущую смету, клиент подтверждает кнопкой без LLM и оплаты',()=>{
 const s=session();sendEstimate(s);assert.equal(estimateConsent(s).status,'waiting');assert.equal(s.last.paymentApprovalBlocked,true);
 respondEstimate(s,request(s));assert.equal(estimateConsent(s).status,'accepted');assert.equal(s.last.reason,'agreed');assert.equal(s.last.paymentApprovalBlocked,false);
 assert.equal(s.payment,null);assert.equal(s.approvedVersion,null);assert.equal(s.chat.at(-1).author,'Клиент');
});
test('отказ клиента блокирует создание платежа, повторный клик не меняет решение',async()=>{
 const s=session();sendEstimate(s);const accept=request(s);respondEstimate(s,request(s,'rejected'));
 assert.equal(estimateConsent(s).status,'rejected');assert.equal(s.last.paymentApprovalBlocked,true);
 assert.throws(()=>respondEstimate(s,accept),/актуальную смету/);
 await assert.rejects(runAgent(s,{action:'confirm',version:s.order.estimate.version},()=>assert.fail('LLM'),()=>assert.fail('MCP')),/Клиент должен подтвердить/);
 sendEstimate(s);assert.equal(estimateConsent(s).status,'waiting');respondEstimate(s,request(s));assert.equal(estimateConsent(s).status,'accepted');
});
test('чужая версия, сумма, старое сообщение и неизвестное решение не подтверждаются',()=>{
 for(const mutation of [{version:999},{total:1},{estimateMessageId:0},{decision:'yes'}]){const s=session();sendEstimate(s);assert.throws(()=>respondEstimate(s,{...request(s),...mutation}));assert.equal(estimateConsent(s).status,'waiting');}
});
test('новая отправка той же версии отзывает кнопку прежнего предложения',()=>{
 const s=session();sendEstimate(s);const old=request(s);sendEstimate(s);assert.throws(()=>respondEstimate(s,old));respondEstimate(s,request(s));assert.equal(estimateConsent(s).status,'accepted');
});
test('Подтверждаю после сметы принимается, условие и последующие изменения блокируют оплату',async()=>{
 const s=session();sendEstimate(s);await converse(s,{text:'Подтверждаю'},{});syncEstimateConsent(s);assert.equal(estimateConsent(s).status,'accepted');assert.equal(s.last.reason,'agreed');
 await converse(s,{author:'Мастер',text:'Добавим ещё рубашку'},{});syncEstimateConsent(s);assert.equal(estimateConsent(s).status,'needs_review');
 await assert.rejects(runAgent(s,{action:'confirm',version:s.order.estimate.version},null,()=>assert.fail('MCP')),/Клиент должен подтвердить/);
 const other=session();sendEstimate(other);await converse(other,{text:'Подтверждаю, если успеете'},{});syncEstimateConsent(other);assert.equal(estimateConsent(other).status,'needs_review');
});
test('Благодарность сохраняет явное согласие, новая договорённость требует проверки', async () => {
  const s = session();
  sendEstimate(s);
  respondEstimate(s, request(s));
  const accepted = estimateConsent(s);
  await converse(s, { author: 'Мастер', text: 'Спасибо, начинаем работу.' }, {});
  syncEstimateConsent(s);
  assert.deepEqual(estimateConsent(s), accepted);
  assert.equal(s.last.paymentApprovalBlocked, false);
  await converse(s, { author: 'Клиент', text: 'Спасибо, добавьте подкладку.' }, {});
  syncEstimateConsent(s);
  assert.equal(estimateConsent(s).status, 'needs_review');
  assert.equal(s.last.paymentApprovalBlocked, true);
});
test('решение переживает восстановление переписки, не выдаёт финансовое разрешение само по себе',t=>{
 const dir=mkdtempSync(join(tmpdir(),'consent-'));const path=join(dir,'store.sqlite');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const s=session();sendEstimate(s);respondEstimate(s,request(s));let store=openOperationStore(path);store.saveChat('client',s);store.close();
 store=openOperationStore(path);const recovered=session();store.restoreChat('client',recovered);store.restore(recovered);syncEstimateConsent(recovered);
 assert.equal(estimateConsent(recovered).status,'accepted');assert.equal(recovered.approvedVersion,null);assert.equal(recovered.payment,null);
 const newer=session();newer.order.estimate.version++;store.restoreChat('client',newer);assert.equal(estimateConsent(newer).status,'unsent');store.close();
});
test('оплаченный заказ и неопределённая операция не допускают согласования новой сметы',()=>{
 for(const patch of [{payment:{id:'p',status:'succeeded'}},{uncertain:true},{operationConflict:true}]){const s=session();Object.assign(s,patch);assert.throws(()=>sendEstimate(s));}
});

test('после согласия отдельное действие мастера создаёт платёж по смете один раз, без модели',async()=>{
 const s=session();sendEstimate(s);respondEstimate(s,request(s));const calls=[];
 const tools=async(name,args)=>{calls.push(name);assert.equal(name,'create_payment');assert.equal(args.amount.value,'1800.00');return{id:'checkout',status:'pending',amount:args.amount,confirmation_url:'https://yookassa.ru/checkout/test'};};
 const noModel=()=>assert.fail('кнопочное согласие не требует LLM');
 await runAgent(s,{action:'confirm',version:s.order.estimate.version,amount:1},noModel,tools);
 assert.equal(s.payment.id,'checkout');assert.equal(s.payment.status,'pending');
 await runAgent(s,{action:'confirm',version:s.order.estimate.version},noModel,tools);
 assert.deepEqual(calls,['create_payment']);
});

test('плашка уточнения остаётся между репликой об изменениях и следующими сообщениями', async () => {
  const s = session();
  sendEstimate(s);
  assert.equal(estimateConsent(s).timelineMessageId, s.chat.at(-1).id);
  await converse(s, { text: 'Подтверждаю' }, {});
  const agreed = s.chat.at(-1).id;
  assert.equal(estimateConsent(s).timelineMessageId, agreed);
  await converse(s, { author: 'Мастер', text: 'Добавим галстук' }, {});
  const changed = s.chat.at(-1).id;
  await converse(s, { author: 'Мастер', text: 'Галстук будет стоить 2000 рублей' }, {});
  assert.equal(estimateConsent(s).status, 'needs_review');
  assert.equal(estimateConsent(s).evidenceId, agreed);
  assert.equal(estimateConsent(s).timelineMessageId, changed);
});
