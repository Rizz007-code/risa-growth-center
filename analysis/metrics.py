import sys; sys.path.insert(0, sys.argv[2])
from load import load
from collections import Counter, defaultdict
import datetime as dt
d=load(sys.argv[1])
def dd(rows,k):
    seen=set(); out=[]
    for r in rows:
        if r[k] in seen: continue
        seen.add(r[k]); out.append(r)
    return out
DM=dd(d['Daily Marketing'],'activity_id'); RH=dd(d['Registration History'],'history_id'); CK=dd(d['Check-ins'],'event_id')
P={p['person_id']:p for p in d['People']}; REG=d['Registrations']; LI=d['Interest and Engagement']
ext=lambda pid: P.get(pid,{}).get('person_type')=='external'
camps=[c['campaign_id'] for c in d['Campaigns']]
def snap(asof):
    end=dt.datetime.combine(asof,dt.time(23,59,59))
    T=[t for t in d['Targets'] if t['effective_at']<=end]; T=T[-1] if T else None
    m={}
    ident={pid for pid,p in P.items() if ext(pid) and p['first_seen_at']<=end}
    regs=[r for r in REG if r['registered_at']<=end and ext(r['person_id'])]
    latest={}
    for h in sorted(RH,key=lambda h:(h['effective_at'],h['history_id'])):
        if h['effective_at']<=end: latest[h['registration_id']]=h['status']
    att={}
    for c in CK:
        if c['occurred_at']<=end and c['result']=='admitted' and c['verification']=='verified' and ext(c['person_id']):
            att.setdefault(c['person_id'],c)
    spend=sum(r['marketing_spend_inr'] or 0 for r in DM if r['activity_date']<=end)
    st=Counter(latest.get(r['registration_id']) for r in regs)
    return dict(target=T and T['target_version'],identified=len(ident),registered=len({r['person_id'] for r in regs}),status=dict(st),visitors=len(att),spend=spend,budget=T and T['marketing_budget_inr'],
      goals=T and (T['identified_external_people_goal'],T['registration_goal'],T['unique_external_visitors_goal']))
for day in [dt.date(2025,2,15),dt.date(2025,3,14),dt.date(2025,3,15),dt.date(2025,4,1),dt.date(2025,4,11),dt.date(2025,4,12),dt.date(2025,4,20)]:
    print(day, snap(day))
# per campaign final
end=dt.datetime(2025,4,20,23,59,59)
latest={}
for h in sorted(RH,key=lambda h:(h['effective_at'],h['history_id'])): latest[h['registration_id']]=h['status']
regby={r['registration_id']:r for r in REG}
att={}
for c in CK:
    if c['result']=='admitted' and c['verification']=='verified' and ext(c['person_id']): att.setdefault(c['person_id'],c)
mismatch=sum(1 for pid,c in att.items() if c['registration_id'] and regby[c['registration_id']]['campaign_id']!=c['campaign_id'])
print('checkin campaign vs reg campaign mismatch',mismatch)
print('first campaign vs reg campaign mismatch',sum(1 for r in REG if P[r['person_id']]['first_campaign_id']!=r['campaign_id']))
print('visitors w/o registration',sum(1 for c in att.values() if not c['registration_id']), Counter(P[p]['first_touch_source'] for p,c in att.items() if not c['registration_id']))
# attendee by registration status
print('final status of attendees',Counter(latest.get(c['registration_id']) for c in att.values()))
regext=[r for r in REG if ext(r['person_id'])]
print('reg ext',len(regext),'status all',Counter(latest[r['registration_id']] for r in regext))
print('show rate by status',{s:(sum(1 for r in regext if latest[r['registration_id']]==s and r['person_id'] in att),sum(1 for r in regext if latest[r['registration_id']]==s)) for s in ['confirmed','interested','cancelled','waitlisted']})
print('%-22s %6s %6s %6s %6s %6s %8s %8s %8s %8s %8s'%('campaign','ident','reg','conf','attnd','show%','spend','impr','clicks','lps','starts'))
for c in d['Campaigns']:
    cid=c['campaign_id']
    ident=sum(1 for p in P.values() if p['person_type']=='external' and p['first_campaign_id']==cid)
    rr=[r for r in regext if r['campaign_id']==cid]
    conf=sum(1 for r in rr if latest[r['registration_id']]=='confirmed')
    a=sum(1 for r in rr if r['person_id'] in att)
    a2=sum(1 for cc in att.values() if cc['campaign_id']==cid)
    dm=[x for x in DM if x['campaign_id']==cid]
    sp=sum(x['marketing_spend_inr'] for x in dm)
    print('%-22s %6d %6d %6d %6d %5.0f%% %8d %8d %8d %8d %8d  cpa=%.0f  cpr=%.0f a2=%d'%(c['campaign_name'],ident,len(rr),conf,a,100*a/max(1,len(rr)),sp,sum(x['impressions'] for x in dm),sum(x['clicks'] for x in dm),sum(x['landing_page_sessions'] for x in dm),sum(x['registration_starts'] for x in dm),sp/max(a,1),sp/max(len(rr),1),a2))
print('unattributed visitors',sum(1 for cc in att.values() if not cc['campaign_id']))
# engagement by campaign
eng=defaultdict(Counter)
for l in LI: eng[l['campaign_id']][l['event_type']]+=1
for k,v in sorted(eng.items(),key=lambda x:str(x[0])): print(k,dict(v))
# weekly registrations
wk=Counter(r['registered_at'].isocalendar()[1] for r in regext); print('weekly regs',sorted(wk.items()))
# L-people (unregistered interested) per campaign
print('L people',Counter(p['first_campaign_id'] for pid,p in P.items() if pid.startswith('L')))
# checkins denied/pending persons later admitted?
print('multi admissions per person',Counter(Counter(c['person_id'] for c in CK if c['result']=='admitted' and c['verification']=='verified').values()))
print('admitted by type',Counter(P[c['person_id']]['person_type'] for c in CK if c['result']=='admitted' and c['verification']=='verified'))
print('day1/day2 unique', Counter(min(c['occurred_at'] for c in CK if c['person_id']==p and c['result']=='admitted' and c['verification']=='verified').date() for p in att))
