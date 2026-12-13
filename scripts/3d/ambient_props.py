"""Candlelight, draughtsman's tools and the trick counter."""
from common import *
from hero_props import chart

def candle(s):
    s.lathe([B,G,B,B,G,B,B,G,B,B,G,B],[(.316,0),(.37,.02),(.39,.061),
            (.388,.093),(.374,.105),(.353,.091),(.249,.069),(.156,.095),
            (.141,.139),(.084,.182),(.109,.243),(.103,.283),(.062,.293)])
    for a in angles(10):
        s.tube(G,[polar(a,r,z) for r,z in [(.062,.28),(.094,.369),(.075,.465),(.05,.562)]],
               [.012,.022,.013,.009],s.n(6,3))
    s.lathe([B,B,B,G,B,B,G,B,B],[(.059,.265),(.099,.36),(.049,.546),(.085,.566),
            (.08,.607),(.102,.657),(.202,.704),(.223,.73),(.202,.754),(.137,.778)])
    count = s.n(48,24)
    s.loft(B,[[polar(a,r+.009*cos(12*a),z+delta*cos(12*a)) for a in angles(count)]
              for r,z,delta in [(.154,.692,0),(.24,.752,.028),(.244,.775,.028),(.167,.756,0)]])
    s.tube(G,[(.248+.12*cos(a),0,.228+.13*sin(a)) for a in angles(s.n(28,14))],.026,loop=True)
    s.tube(B,[(.328,0,.326),(.353,0,.38),(.323,0,.409),(.295,0,.382)],.018)
    def melt(a):
        return .019*cos(3*a)+.012*sin(5*a)
    s.loft(WAX,[[polar(a,r+.003*cos(a*5),z+d*melt(a)) for a in angles(s.n(36,14))]
            for r,z,d in [(.136,.746,0),(.147,.802,0),(.144,1.44,0),(.152,1.648,1),
                          (.131,1.67,1),(.099,1.621,.5),(.041,1.598,0)]])
    for i,a in enumerate(angles(13)):
        z = 1.653+melt(a)
        h = .084+.12*(1+sin(i*4.75))+.18*(i%4==0)
        s.tube(WAX,[polar(a+t,r,v) for r,v,t in [(.123,z,0),(.144,z-.027,0),(.144,z-.067,0),
               (.145,z-.6*h,.048),(.147,z-h,.082),(.142,z-h-.019,.079)]],
               [.021,.034,.024,.014,.019,.007],s.n(7,3))
    s.tube(I,[(0,0,1.592),(.018,0,1.681),(.005,0,1.729)],.012)
    s.group('Flame',(0,0,1.699))
    s.loft(FIRE,[[(x+r*cos(a),r*sin(a),z) for a in angles(s.n(16,8))]
                 for x,r,z in [(0,.014,1.699),(0,.056,1.73),(.01,.072,1.79),(.02,.055,1.861),
                               (.018,.027,1.929),(-.009,.014,1.988),(-.022,.002,2.045)]])

def lantern(s):
    s.lathe([D,B,G,B,B],[(.252,0),(.29,.033),(.277,.057),(.285,.089),(.242,.113),(.232,.151)],
            6,phase=pi/6,smooth=False)
    s.lathe(JADE,[(.212,.126),(.214,.541),(.17,.596)],6,phase=pi/6,smooth=False)
    for a in angles(6,pi/6):
        if not s.low:
            s.tube(G,[polar(a,r,z) for r,z in [(.259,.131),(.248,.211),(.248,.468),(.262,.552)]],.008)
            s.ball(G,polar(a,.247,.155),.029)
            s.ball(G,polar(a,.247,.498),.028)
        s.tube(B,[polar(a,r,z) for r,z in [(.238,.11),(.226,.204),(.226,.473),(.24,.565)]],.023)
        for sign in (-1,1):
            s.tube(G,[polar(a+sign*t,r,z) for t,r,z in [(0,.228,.321),(.06,.231,.43),
                    (.223,.213,.507),(pi/6,.204,.548)]],.011)
        b = a+pi/6
        s.tube(B,[polar(b+t,r,z) for t,r,z in [(0,.19,.19),(.205,.195,.297),
                (0,.192,.404),(-.205,.195,.297)]],.008,4,True)
        s.ball(G,polar(b,.194,.296),.024,8,4)
    s.lathe([B,G,B],[(.236,.532),(.274,.563),(.272,.582),(.218,.611)],6,phase=pi/6,smooth=False)
    for a in angles(12):
        s.tube(B,[polar(a,r,z) for r,z in [(.208,.589),(.156,.66),(.079,.69),(.042,.741)]],
               [.049,.029,.017,.012],s.n(7,3))
    s.lathe(G,[(.056,.695),(.065,.726),(.029,.755),(.012,.797)],12)
    s.tube(B,[(.211*cos(a),0,.579+.321*sin(a)) for a in
              [i*pi/s.n(24,12) for i in range(s.n(24,12)+1)]],.012)
    for x in (-.213,.213):
        s.ball(G,(x,0,.583),.027)

def tray(s):
    s.loft([D,W,B,G,D],[[polar(a,r+d*cos(a*16),z) for a in angles(s.n(96,32))]
           for r,d,z in [(.55,0,0),(.619,.011,.044),(.612,.011,.108),(.617,.011,.136),
                         (.596,.011,.147),(.53,0,.083)]])
    for m,x,y,f,profile in [
        (EM,-.221,-.111,.84,[(.117,0),(.189,.052),(.222,.157),(.201,.256),(.127,.334),(.064,.362),(.069,.452)]),
        (AM,.194,-.176,.78,[(.123,0),(.186,.148),(.179,.239),(.06,.341),(.062,.391)]),
        (AB,.073,.249,1,[(.114,0),(.16,.104),(.133,.243),(.071,.352),(.046,.422),(.05,.568)])]:
        z = .085+profile[-1][1]*f
        s.lathe(m,[(r,.085+h*f) for r,h in profile],8 if m==AM else s.n(24,10),(x,y),smooth=m!=AM)
        s.lathe([B,G,B,G],[(.073,z-.056),(.076,z-.045),(.065,z-.037),(.068,z),(.079,z+.019)],s.n(16,6),(x,y))
        s.lathe(W,[(.05,z+.011),(.058,z+.068),(.047,z+.083)],s.n(12,6),(x,y))
        reach = {EM:.228,AM:.191,AB:.121}[m]
        s.tube(G,[(x-.053,y-.033,z-.036),(x+.018,y-reach+.024,z-.085),(x+.031,y-reach,z-.124)],.006,4)
        s.box(P,(x+.031,y-reach,z-.151),(.092,.017,.1),.005)
        s.gem(I,(x+.031,y-reach-.01,z-.15),.032,.003,4,.42,front=True)

def quill(s):
    s.box(W,(0,0,.046),(.59,.58,.092),.041)
    s.box(B,(0,0,.084),(.554,.537,.038),.017)
    s.lathe([B,AM,I,I,AM,B,G,I],[(.186,.102),(.206,.126),(.214,.209),(.192,.263),
            (.134,.303),(.104,.328),(.119,.348),(.114,.376),(.082,.371)],8,phase=pi/8,smooth=False)
    for x in (-.217,.217):
        s.tube(B,[(x,-.14,.101),(x,-.14,.162),(x,-.094,.124),(x,-.061,.164),(x,-.061,.106)],.018)
    def stem(t):
        return V((-.024+.464*t-.257*t*t,.016+.105*t*t,.332+.858*t))
    s.tube(G,[stem(0),stem(.138),stem(.238)],[.013,.019,.011])
    s.tube(P,[stem(i/16) for i in range(3,17)],[.014-.00078*i for i in range(3,17)])
    for sign in (-1,1):
        n = s.n(24,12)
        for i in range(n):
            t = .228+.76*i/n
            gap = .42 if i%5==1 else .07
            path = []
            for u in (t,t+.76*(1-gap)/n):
                w = (.11 if sign==1 else .16)*sin(pi*(u-.216)/.79)**.74
                w *= .72 if i%7==0 else 1
                p = stem(u)
                path.append(s.row([p,p+V((w*sign*.47,-w*.13,.26*w)),p+V((sign*w,w*.07,w*.74))]))
            a,b = path
            for j in range(2):
                s.face(P,[a[j],a[j+1],b[j+1],b[j]][::sign])
    s.tube(G,[stem(.2),stem(.283)],.016)
    if not s.low:
        for z,r in [(.122,.208),(.258,.197),(.341,.12)]:
            s.ring(B,(0,0,z),r,.006,8,sides=5)
        for a in angles(8):
            s.tube(G,[polar(a+pi/8,.207,.128),polar(a+pi/8,.217,.207),
                      polar(a+pi/8,.191,.262)],.005,4)

def scroll(s):
    def height(x,y):
        return .063+.016*sin(5*x+6*y)+.048*(y/.61)**6
    rows = []
    for i in range(s.n(20,8)+1):
        x = .92*(i/s.n(20,8)-.5)
        rows.append(s.row([(x,y,height(x,y)) for y in
                           [1.236*(j/s.n(24,10)-.5) for j in range(s.n(24,10)+1)]]))
    for a,b in zip(rows,rows[1:]):
        for j in range(len(a)-1):
            s.face(P,[a[j],b[j],b[j+1],a[j+1]])
    for k in (-1,1):
        y = .65*k
        s.tube(P,[(-.465,y,.105),(.465,y,.105)],.105,s.n(32,16))
        for side in (-1,1):
            s.tube(W,[(x*side,y,.105) for x in (.46,.495,.547,.58)],[.059,.08,.064,.034],s.n(16,8))
            s.tube(B,[(.482*side,y,.105),(.511*side,y,.105)],.085,s.n(16,8))
            s.ring(G,(.428*side,y,.105),.106,.007,s.n(20,8),(1,0,0),4)
            s.tube(I,[(x,v,height(x,v)+.003) for v in [j*.55/s.n(10,5) for j in range(-s.n(10,5),s.n(10,5)+1)]
                      for x in [.409*side]],.005,4)
    chart(s,0,.105,height,.329)
    for t in (-1,1):
        s.tube(G,[(x,y,height(x,y)+.006) for x,y in [(.185,-.341),(.194+t*.07,-.426),
                                                        (.19+t*.1,-.55)]],.016,4)
    s.lathe(L,[(.097,.05),(.118,.089),(.113,.124),(.086,.114)],s.n(20,12),(.19,-.35))
    s.gem(G,(.19,-.35,.12),.079,.008,6,.44)

def token(s):
    n = s.n(96,36)
    s.loft([B,G,G,B,B],[[polar(a,r+delta*cos(a*n/2),z) for a in angles(n)]
             for r,z,delta in [(.133,0,0),(.138,.008,.002),(.138,.038,.002),
                               (.134,.055,0),(.12,.055,0),(.111,.033,0)]])
    s.gem(G,(0,0,.034),.111,.019,6,.49,pi/2)
    s.lathe(EM,[(.037,.041),(.031,.054),(.021,.055)],12,smooth=False)
    for a in angles(6):
        s.ball(G,polar(a,.091,.036),(.009,.009,.007),s.n(8,5),4)

ASSETS = {'candle':((.78,2.045,.78),candle),'rune_lantern':((.5,.912,.58),lantern),
          'potion_tray':((1.26,.785,1.26),tray),'ink_quill':((.59,1.19,.58),quill),
          'scroll':((1.16,.21,1.51),scroll),'trick_token':((.28,.055,.28),token)}
