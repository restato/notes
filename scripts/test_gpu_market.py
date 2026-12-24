import datetime as dt
import unittest
from build_gpu_market import normalize, update, summary

def offer(**kw):
    x=dict(gpuShortName="H100",gpuCount=8,gpuMemory="80GB",price=16,priceBasis="node",provider="test",region="us",type="instant",connectorVerified=True,availabilityLevel=None,available=3)
    x.update(kw); return x
def payload(*rows): return {"success":True,"data":list(rows)}
class MarketTests(unittest.TestCase):
    def test_node_price_and_exact_bundle(self):
        r=normalize(payload(offer()))[0]; self.assertEqual((r["price"],r["count"],r["quantity"]),(2,8,3))
    def test_gpu_basis(self):
        self.assertEqual(normalize(payload(offer(priceBasis="gpu",price=2)))[0]["price"],2)
    def test_qualitative_not_count(self):
        r=normalize(payload(offer(available=0,availabilityLevel="LOW")))[0]; self.assertEqual((r["state"],r["quantity"]),("low",None))
    def test_unknown_not_stock(self):
        r=normalize(payload(offer(available=0,availabilityLevel="UNKNOWN")))[0]; self.assertEqual(r["state"],"unknown")
    def test_no_stock(self):
        self.assertEqual(normalize(payload(offer(available=0,availabilityLevel="NONE")))[0]["state"],"none")
    def test_dedup_and_no_summing(self):
        rows=normalize(payload(offer(),offer(),offer(region="eu"))); self.assertEqual(len(rows),2)
        self.assertEqual(summary(rows)["H100|80GB|8|instant"]["providers"],1)
    def test_not_rank_estimate(self):
        rows=normalize(payload(offer(),offer(price=1,available=0,availabilityLevel="HIGH"))); self.assertEqual(summary(rows)["H100|80GB|8|instant"]["min"],2)
    def test_reject_no_basis(self):
        with self.assertRaises(ValueError):normalize(payload(offer(priceBasis=None)))
    def test_failure_preserves_last(self):
        now=dt.datetime(2026,12,25,tzinfo=dt.timezone.utc); a=update({},payload(offer()),now)
        b=update(a,None,now+dt.timedelta(days=1),"TimeoutError"); self.assertEqual(a["latest"],b["latest"]);self.assertEqual(a["days"],b["days"])
    def test_daily_replace(self):
        now=dt.datetime(2026,12,25,tzinfo=dt.timezone.utc); a=update({},payload(offer()),now)
        b=update(a,payload(offer(price=24)),now+dt.timedelta(hours=4));self.assertEqual(len(b["days"]),1);self.assertEqual(b["days"][0]["groups"]["H100|80GB|8|instant"]["min"],3)
