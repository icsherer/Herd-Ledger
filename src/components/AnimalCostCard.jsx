import { useEffect, useState } from "react";
import { Card } from "./ui.jsx";
import { formatCompactDollar } from "../lib/helpers.js";
import { shouldQueryAnimalCosts } from "../lib/animalCosts.js";

function totalsFromRows(rows) {
  let purchase = 0;
  let expenses = 0;
  let sales = 0;
  let saleCount = 0;
  for (const row of rows || []) {
    const amount = Number(row.amount) || 0;
    const type = String(row.type || "").trim().toLowerCase();
    if (type === "purchase") purchase += amount;
    else if (type === "expense") expenses += amount;
    else if (type === "sale") {
      sales += amount;
      saleCount += 1;
    }
  }
  return { purchase, expenses, sales, saleCount, totalCost: purchase + expenses };
}

function Metric({ label, value, color }) {
  return (
    <div>
      <div style={{ fontSize: "11px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px", marginBottom: "4px" }}>{label}</div>
      <div className="hl-summary-dollar" style={{ fontFamily: "'Playfair Display'", fontSize: "20px", fontWeight: 700, color: color || "var(--ink)" }}>{value}</div>
    </div>
  );
}

export default function AnimalCostCard({ animalId, supabase, userId }) {
  const canQuery = Boolean(animalId && supabase && shouldQueryAnimalCosts(userId));
  const [loading, setLoading] = useState(canQuery);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!animalId || !supabase || !shouldQueryAnimalCosts(userId)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset local card state when the animal/user context is missing
      setRows([]);
      setError("");
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    setError("");
    supabase
      .from("transactions")
      .select("amount, type")
      .eq("animal_id", animalId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .then(({ data, error: queryError }) => {
        if (cancelled) return;
        if (queryError) {
          setRows([]);
          setError("Could not load costs.");
        } else {
          setRows(data || []);
        }
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setRows([]);
        setError("Could not load costs.");
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [animalId, userId, supabase]);

  const { purchase, expenses, sales, saleCount, totalCost } = totalsFromRows(rows);
  const net = sales - totalCost;
  const hasSales = saleCount > 0;

  return (
    <div className="hl-profile-section">
      <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.8px", marginBottom: "10px" }}>
        Cost of Production
      </div>
      <Card style={{ padding: "18px 20px", borderLeft: "4px solid var(--brass)" }}>
        {loading ? (
          <div style={{ fontSize: "14px", color: "var(--muted)" }}>Loading costs…</div>
        ) : error ? (
          <div style={{ fontSize: "14px", color: "var(--muted)" }}>{error}</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "12px 14px", borderRadius: "var(--radius)", background: "var(--cream)", fontSize: "14px", color: "var(--ink2)" }}>
            No costs recorded for this animal yet.
          </div>
        ) : (
          <div className="hl-detail-grid">
            <Metric label="Purchase" value={formatCompactDollar(purchase)} />
            <Metric label="Expenses" value={formatCompactDollar(expenses)} />
            <Metric label="Total Cost" value={formatCompactDollar(totalCost)} />
            {hasSales && <Metric label="Sale proceeds" value={formatCompactDollar(sales)} color="var(--green)" />}
            {hasSales && <Metric label="Net" value={formatCompactDollar(net)} color={net >= 0 ? "var(--green)" : "var(--danger2)"} />}
          </div>
        )}
      </Card>
    </div>
  );
}
