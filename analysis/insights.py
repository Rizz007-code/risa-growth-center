import sys; sys.path.insert(0, sys.argv[2])
from load import load
from collections import Counter, defaultdict
import datetime as dt
d=load(sys.argv[1])
# exact dup check
for t,k in [('Daily Marketing','activity_id'),('Registration History','history_id'),('Check-ins','event_id')]:
    g=defaultdict(list)
    for r in d[t]: g[r[k]].append(r)
    print(t,'dupe groups',sum(1 for v in g.values() if len(v)>1),'non-identical',sum(1 for v in g.values() if len(v)>1 and any(x!=v[0] for x in v)))
P={p['person_id']:p for p in d['People']}
seen=set();CK=[]
for c in d['Check-ins']:
    if c['event_id'] in seen: continue
    seen.add(c['event_id']);CK.append(c)
att={c['person_id'] for c in CK if c['result']=='admitted' and c['verification']=='verified' and P[c['person_id']]['person_type']=='external'}
REG=[r for r in d['Registrations'] if P[r['person_id']]['person_type']=='external']
seen=set();RH=[]
for h in d['Registration History']:
    if h['history_id'] in seen: continue
    seen.add(h['history_id']);RH.append(h)
latest={}
hist=defaultdict(list)
for h in sorted(RH,key=lambda h:(h['effective_at'],h['history_id'])): latest[h['registration_id']]=h['status']; hist[h['registration_id']].append(h['status'])
conf=[r for r in REG if latest[r['registration_id']]=='confirmed']
ev=defaultdict(set)
for l in d['Interest and Engagement']: ev[l['person_id']].add(l['event_type'])
def rate(rows): return '%d/%d=%.0f%%'%(sum(1 for r in rows if r['person_id'] in att),len(rows),100*sum(1 for r in rows if r['person_id'] in att)/max(1,len(rows)))
for e in ['brochure_download','event_question_submitted','nurture_email_opened','nurture_email_clicked','opted_out','page_visit']:
    print('confirmed show rate with',e,rate([r for r in conf if e in ev[r['person_id']]]),'without',rate([r for r in conf if e not in ev[r['person_id']]]))
# lead time
def bucket(r):
    days=(dt.datetime(2025,4,12)-r['registered_at']).days
    return '0-7' if days<=7 else '8-21' if days<=21 else '22-42' if days<=42 else '43+'
for b in ['0-7','8-21','22-42','43+']: print('lead',b,rate([r for r in conf if bucket(r)==b]))
# reconfirmed after cancel
print('ever cancelled then confirmed',rate([r for r in conf if 'cancelled' in hist[r['registration_id']]]))
print('history patterns',Counter(tuple(v) for v in hist.values()).most_common(8))
# show rate by campaign for confirmed
for cid in ['C01','C02','C03','C04','C05','C06','C07']:
    cc=[r for r in conf if r['campaign_id']==cid]
    print(cid,'confirmed show',rate(cc), 'regs',sum(1 for r in REG if r['campaign_id']==cid),'cancel',sum(1 for r in REG if r['campaign_id']==cid and latest[r['registration_id']]=='cancelled'))
# check-in throughput
hr=Counter((c['occurred_at'].date(),c['occurred_at'].hour) for c in CK if c['result']=='admitted')
print('peak hourly admissions',hr.most_common(5)); print('scanner vs manual unique',Counter(c['source'] for c in CK))
# spend by month & campaign weekly regs
wk=defaultdict(Counter)
for r in REG: wk[r['campaign_id']][r['registered_at'].strftime('%m-%d')[:2]]+=1
print({k:dict(v) for k,v in sorted(wk.items())})
sp=defaultdict(Counter)
seen=set()
for x in d['Daily Marketing']:
    if x['activity_id'] in seen: continue
    seen.add(x['activity_id']); sp[x['campaign_id']][x['activity_date'].strftime('%m')]+=x['marketing_spend_inr']
print({k:dict(v) for k,v in sorted(sp.items())})
# denied people later admitted
den={c['person_id'] for c in CK if c['result']!='admitted'}
print('denied/pending persons',len(den),'later admitted',len(den&att))
print('L people engaged events',Counter(e for pid in P if pid.startswith('L') for e in ev[pid]))
print('Walk-in persons interactions',sum(1 for pid in P if pid.startswith('W') and ev[pid]))
print('Max regs/day',Counter(r['registered_at'].date() for r in REG).most_common(3))
