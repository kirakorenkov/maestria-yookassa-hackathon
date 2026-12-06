import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { createManualEstimateOffer, validateEstimateOffer } from './estimates.mjs';
import { sendEstimate, respondEstimate, estimateConsent } from './estimate-consent.mjs';
const make=()=>newSession(structuredClone(scenarios.find(s=>s.key==='no-reply')));
const edit=(s,items)=>createManualEstimateOffer(s,{version:s.order.estimate.version,total:s.order.estimate.total,offerId:s.estimateOffer?.id??null,items});
test('Ручная правка: новая версия и итог, прежнее согласие не действует',()=>{
 const s=make();sendEstimate(s);const old=estimateConsent(s);
 respondEstimate(s,{...old,estimateMessageId:old.messageId,decision:'accepted'});
 s.estimateOffer=edit(s,[['Пошив рубашки',2000],['Пошив брюк',13000]]);
 const next=validateEstimateOffer(s,s.estimateOffer.id);
 assert.equal(next.estimate.total,15000);assert.equal(next.estimate.version,old.version+1);
 const fresh=newSession(next);assert.equal(estimateConsent(fresh).status,'waiting');assert.equal(fresh.approvedVersion,null);assert.equal(fresh.payment,null);
 assert.throws(()=>respondEstimate(fresh,{...old,estimateMessageId:old.messageId,decision:'accepted'}));
 assert.deepEqual(next.estimate.baseItems,next.estimate.items);
});
test('Удаление вещи удаляет зависимые услуги, остальные строки сохраняются',()=>{
 const s=make();s.order.estimate.items=[['Жакет',12000],['Подкладка',3000],['Брюки',6000]];s.order.estimate.total=21000;s.order.estimate.itemDependencies={'Подкладка':'Жакет'};
 const offer=edit(s,[['Подкладка',3000],['Брюки',6000]]);assert.deepEqual(offer.items,[['Брюки',6000]]);assert.equal(offer.total,6000);
});
test('Переименование вещи сохраняет стоимость и связь с подкладкой', () => {
  const session = newSession(structuredClone(scenarios.find(order => order.key === 'old-estimate')));
  session.estimateOffer = edit(session, [
    ['Пошив классического жакета', 12000, 'Пошив жакета'],
    ['Подкладка', 3000, 'Подкладка'],
  ]);
  const next = validateEstimateOffer(session, session.estimateOffer.id);
  assert.equal(next.estimate.total, 15000);
  assert.deepEqual(next.estimate.itemDependencies, { Подкладка: 'Пошив классического жакета' });
  assert.deepEqual(next.estimate.items, [['Пошив классического жакета', 12000], ['Подкладка', 3000]]);
  const afterRename = newSession(next);
  assert.throws(() => edit(afterRename, [['Подкладка', 3000, 'Подкладка']]), /Проверьте итог/);
});
test('Некорректные цены, пустой состав, повторы, старый расчёт и платёж блокируют правку',()=>{
 const s=make();
 for(const items of [[],[['Рубашка',0]],[['Рубашка',-1]],[['Рубашка',1.5]],[['Рубашка','2000']],[['Рубашка',10000001]],[['',2000]],[['Рубашка',2000],['рубашка',1000]],Array.from({length:11},(_,i)=>['Работа '+i,1])])assert.throws(()=>edit(s,items));
 assert.throws(()=>createManualEstimateOffer(s,{version:0,total:s.order.estimate.total,items:[['Работа',100]]}));
 s.estimateOffer={id:'new'};assert.throws(()=>createManualEstimateOffer(s,{version:s.order.estimate.version,total:s.order.estimate.total,offerId:'old',items:[['Работа',100]]}));
 for(const status of ['pending','succeeded']){s.payment={id:'p',status};assert.throws(()=>edit(s,[['Работа',100]]));}
 s.payment=null;s.uncertain=true;assert.throws(()=>edit(s,[['Работа',100]]));
});
