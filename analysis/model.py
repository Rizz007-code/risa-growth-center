# 2026 Bengaluru plan model, calibrated on CampusFest 2025 channel rates (sourced from dataset)
import json
H = {  # 2025 actuals (external people, final snapshot)
 'College Partnerships':dict(spend=31000,ident=500,reg=450,conf=420,att=385),
 'Student Referrals':   dict(spend=19000,ident=410,reg=350,conf=320,att=275),
 'Campus Ambassadors':  dict(spend=42000,ident=600,reg=520,conf=480,att=390),
 'Organic Search':      dict(spend=14000,ident=290,reg=250,conf=225,att=195),
 'Community Groups':    dict(spend=16000,ident=250,reg=200,conf=185,att=165),
 'Paid Social':         dict(spend=93000,ident=960,reg=680,conf=580,att=340),
 'Creator Partners':    dict(spend=59000,ident=490,reg=350,conf=290,att=175),
}
WALKIN_2025=125
def rates(h): return h['spend']/h['ident'], h['reg']/h['ident'], h['conf']/h['reg'], h['att']/h['conf']
SCEN = {
 'base': dict(
   spend={'College Partnerships':70000,'Student Referrals':40000,'Campus Ambassadors':55000,'Organic Search':14000,'Community Groups':16000,'Paid Social':35000,'Creator Partners':10000},
   elasticity={'College Partnerships':0.20,'Student Referrals':0.25,'Campus Ambassadors':0.30,'Organic Search':0.0,'Community Groups':0.0,'Paid Social':0.35,'Creator Partners':0.35},
   show_lift=0.05, reg_lift=0.03, walkins=150, recovery_rate=0.15, show_cost=25000, recovery_cost=15000, reserve=20000),
 'stretch': dict(
   spend={'College Partnerships':85000,'Student Referrals':50000,'Campus Ambassadors':55000,'Organic Search':14000,'Community Groups':16000,'Paid Social':25000,'Creator Partners':0},
   elasticity={'College Partnerships':0.12,'Student Referrals':0.15,'Campus Ambassadors':0.25,'Organic Search':0.0,'Community Groups':0.0,'Paid Social':0.35,'Creator Partners':0.35},
   show_lift=0.08, reg_lift=0.05, walkins=250, recovery_rate=0.25, show_cost=30000, recovery_cost=15000, reserve=10000),
}
def run(name,s):
    rows=[];T=dict(spend=0,ident=0,reg=0,conf=0,att=0)
    for ch,h in H.items():
        cpi,r1,r2,r3=rates(h); sp=s['spend'][ch]
        if sp==0: continue
        scale=sp/h['spend']; cpi2=cpi*scale**s['elasticity'][ch]
        ident=sp/cpi2; reg=ident*min(0.97,r1+s['reg_lift']); conf=reg*r2; att=conf*min(0.95,r3)
        rows.append(dict(channel=ch,spend=sp,cpi=round(cpi2),ident=round(ident),reg=round(reg),conf=round(conf),show=round(100*min(0.95,r3)),att=round(att),cpa=round(sp/att)))
        for k,v in [('spend',sp),('ident',ident),('reg',reg),('conf',conf),('att',att)]: T[k]+=v
    base_show=T['att']/T['conf']
    lift_att=T['conf']*min(s['show_lift'],0.95-base_show)
    unreg=T['ident']-T['reg']; rec_reg=unreg*s['recovery_rate']; rec_att=rec_reg*(T['conf']/T['reg'])*(base_show+s['show_lift'])
    total=T['att']+lift_att+rec_att+s['walkins']
    spend=T['spend']+s['show_cost']+s['recovery_cost']+s['reserve']
    return dict(name=name,rows=rows,channel_att=round(T['att']),ident=round(T['ident']),reg=round(T['reg']+rec_reg),conf=round(T['conf']+rec_reg*T['conf']/T['reg']),
        blended_show_before=round(100*base_show,1),show_after=round(100*(base_show+s['show_lift']),1),show_engine_att=round(lift_att),recovery_att=round(rec_att),walkins=s['walkins'],total=round(total),spend=spend,cpa=round(spend/total))
out={k:run(k,v) for k,v in SCEN.items()}
# status quo: replay 2025
out['status_quo']=dict(total=2050,spend=274000,cpa=round(274000/2050))
for k,v in out.items():
    print('=== ',k, {x:y for x,y in v.items() if x!='rows'})
    for r in v.get('rows',[]): print('   ',r)
# incremental per idea (base): compare to replay of 2025 rates at 2025 spend
def channel_att(ch,sp,el,lift=0):
    cpi,r1,r2,r3=rates(H[ch]); cpi2=cpi*(sp/H[ch]['spend'])**el; i=sp/cpi2; return i*min(.97,r1+lift)*r2*r3
b=SCEN['base']
for ch in H: print('incr',ch, round(channel_att(ch,b['spend'][ch],b['elasticity'][ch],b['reg_lift'])-H[ch]['att']) if b['spend'][ch] else -H[ch]['att'])
# sensitivity on base
for d in [-0.05,0.05]:
    s=dict(SCEN['base']); s['show_lift']=SCEN['base']['show_lift']+d; print('show lift',s['show_lift'],run('x',s)['total'])
json.dump(out,open(__file__.replace('model.py','model_out.json'),'w'),indent=1)
