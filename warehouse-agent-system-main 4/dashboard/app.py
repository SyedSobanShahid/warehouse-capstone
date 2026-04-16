"""
Warehouse Agent Dashboard
==========================
Interactive Streamlit dashboard for the two-agent system.

Run: streamlit run dashboard/app.py
"""

import streamlit as st
import pandas as pd
import numpy as np
import plotly.express as px
import plotly.graph_objects as go
from plotly.subplots import make_subplots
from datetime import datetime, timedelta
import json, os, sys

# Path setup
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from config import *
from tools.dock_tools import (
    get_todays_schedule, analyze_congestion,
    generate_reschedule_recommendations, get_dock_performance_history,
    get_carrier_reliability,
)
from tools.task_tools import (
    get_task_queue, calculate_zone_balance, score_tasks,
    get_inbound_predictions, isolate_exceptions, simulate_reprioritization,
)
from tools.kpi_engine import compute_agent_impact, compute_period_summary
from agents.orchestrator import run_pipeline


# ═══════════════════════════════════════════════════════════════════
# PAGE CONFIG
# ═══════════════════════════════════════════════════════════════════

st.set_page_config(
    page_title="Warehouse Agent System",
    page_icon="🏭",
    layout="wide",
    initial_sidebar_state="expanded",
)

# Custom CSS
st.markdown("""
<style>
    .main .block-container { padding-top: 1rem; max-width: 1400px; }
    .metric-card {
        background: linear-gradient(135deg, #0F1B2D 0%, #1A2744 100%);
        padding: 1.2rem; border-radius: 12px; color: white;
        border-left: 4px solid #14B8A6;
    }
    .metric-card h3 { margin: 0; font-size: 0.85rem; opacity: 0.8; }
    .metric-card h1 { margin: 0.3rem 0 0 0; font-size: 2rem; }
    .metric-card .delta { font-size: 0.9rem; }
    .delta-positive { color: #5EEAD4; }
    .delta-negative { color: #F97316; }
    .stTabs [data-baseweb="tab-list"] { gap: 8px; }
    .stTabs [data-baseweb="tab"] {
        background-color: #1A2744; color: white; border-radius: 8px;
        padding: 8px 20px;
    }
    .stTabs [aria-selected="true"] {
        background-color: #14B8A6 !important; color: white !important;
    }
    div[data-testid="stMetricValue"] { font-size: 1.8rem; }
</style>
""", unsafe_allow_html=True)


# ═══════════════════════════════════════════════════════════════════
# SIDEBAR
# ═══════════════════════════════════════════════════════════════════

with st.sidebar:
    st.image("https://img.icons8.com/fluency/96/warehouse.png", width=60)
    st.title("🏭 Warehouse Agents")
    st.caption("Agentic AI for Inbound Scheduling & Task Prioritization")
    
    st.divider()
    
    # Date selector
    available_dates = pd.date_range(SYNTH_START_DATE, SYNTH_END_DATE, freq="B")
    selected_date = st.date_input(
        "📅 Select Date",
        value=pd.Timestamp("2024-10-15"),
        min_value=available_dates[0],
        max_value=available_dates[-1],
    )
    date_str = selected_date.strftime("%Y-%m-%d")
    
    st.divider()
    
    # Mode selector
    mode = st.radio(
        "⚙️ Agent Mode",
        ["Rule-Based (No API Key)", "LLM-Powered (API Key Required)"],
        index=0,
    )
    agent_mode = "rule" if "Rule" in mode else "llm"
    
    if agent_mode == "llm":
        provider = st.selectbox("LLM Provider", ["openai", "anthropic"])
    else:
        provider = "openai"
    
    st.divider()
    
    # Run button
    run_agents = st.button("🚀 Run Agent Pipeline", type="primary", use_container_width=True)
    
    st.divider()
    st.caption("Group 7 | IDS 560 Capstone")
    st.caption("Agentic AI for Warehouse Operations")


# ═══════════════════════════════════════════════════════════════════
# MAIN CONTENT
# ═══════════════════════════════════════════════════════════════════

st.markdown(f"# 🏭 Warehouse Operations Dashboard")
st.markdown(f"**Date:** {date_str} &nbsp; | &nbsp; **Mode:** {agent_mode.upper()}")

# Tabs
tab_overview, tab_dock, tab_tasks, tab_kpis, tab_agent_log = st.tabs([
    "📊 Overview", "🚛 Dock Scheduling", "📋 Task Prioritization",
    "📈 KPI Impact", "🤖 Agent Reasoning"
])


# ─── TAB 1: OVERVIEW ─────────────────────────────────────────────

with tab_overview:
    # Quick KPI cards
    kpi_impact = compute_agent_impact(date_str)
    baseline = kpi_impact.get("baseline", {})
    improved = kpi_impact.get("with_agents", {})
    
    col1, col2, col3, col4, col5, col6 = st.columns(6)
    
    metrics = [
        ("Carrier Wait", "carrier_wait_time_mins", "min", col1),
        ("Cycle Time", "inbound_to_putaway_mins", "min", col2),
        ("Dock Util.", "dock_utilization_pct", "%", col3),
        ("Zone Balance", "task_queue_balance_cv", "CV", col4),
        ("SLA Breach", "sla_breach_rate_pct", "%", col5),
        ("Exception Res.", "exception_resolution_mins", "min", col6),
    ]
    
    for label, key, unit, col in metrics:
        before = baseline.get(key, 0)
        after = improved.get(key, 0)
        delta = after - before
        delta_pct = ((after - before) / before * 100) if before else 0
        
        with col:
            st.metric(
                label=label,
                value=f"{after:.1f}{unit}",
                delta=f"{delta:+.1f} ({delta_pct:+.0f}%)",
                delta_color="inverse" if key != "dock_utilization_pct" else "normal",
            )
    
    st.divider()
    
    # Schedule overview + zone balance side by side
    col_left, col_right = st.columns(2)
    
    with col_left:
        st.subheader("📅 Today's Dock Schedule")
        schedule = get_todays_schedule(date_str)
        appts = schedule.get("appointments", [])
        if appts:
            df_appts = pd.DataFrame(appts)
            df_appts["hour"] = pd.to_datetime(df_appts["scheduled_time"]).dt.hour
            
            fig = px.histogram(
                df_appts, x="hour", color="shipment_size",
                nbins=16, title="Appointment Distribution by Hour",
                labels={"hour": "Hour of Day", "count": "Appointments"},
                color_discrete_map={"small": "#5EEAD4", "medium": "#14B8A6", "large": "#0D9488"},
            )
            fig.update_layout(
                template="plotly_dark",
                paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
                font_color="white", height=350,
            )
            st.plotly_chart(fig, use_container_width=True)
    
    with col_right:
        st.subheader("🏗️ Zone Workload Balance")
        balance = calculate_zone_balance(date_str)
        zone_data = []
        for z, d in balance["zones"].items():
            zone_data.append({
                "Zone": f"Zone {z}",
                "Tasks": d["pending_tasks"],
                "Capacity": d["capacity"],
                "Status": d["status"],
            })
        df_zones = pd.DataFrame(zone_data)
        
        fig = go.Figure()
        fig.add_trace(go.Bar(
            x=df_zones["Zone"], y=df_zones["Tasks"],
            name="Pending Tasks", marker_color="#14B8A6",
        ))
        fig.add_trace(go.Bar(
            x=df_zones["Zone"], y=df_zones["Capacity"],
            name="Capacity", marker_color="#F97316", opacity=0.3,
        ))
        fig.update_layout(
            template="plotly_dark",
            paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
            font_color="white", height=350, barmode="overlay",
            title=f"Zone Balance (CV = {balance['coefficient_of_variation']:.3f})",
        )
        st.plotly_chart(fig, use_container_width=True)


# ─── TAB 2: DOCK SCHEDULING ──────────────────────────────────────

with tab_dock:
    st.subheader("🚛 Agent 1: Dock Scheduling Analysis")
    
    congestion = analyze_congestion(date_str)
    
    # Congestion heatmap
    heatmap_data = congestion.get("heatmap", [])
    if heatmap_data:
        df_heat = pd.DataFrame(heatmap_data)
        
        colors = []
        for s in df_heat["severity"]:
            if s == "CRITICAL": colors.append("#EF4444")
            elif s == "HIGH": colors.append("#F97316")
            elif s == "MODERATE": colors.append("#EAB308")
            else: colors.append("#14B8A6")
        
        fig = go.Figure()
        fig.add_trace(go.Bar(
            x=df_heat["time"], y=df_heat["rate"],
            marker_color=colors,
            text=[f"{r:.0%}" for r in df_heat["rate"]],
            textposition="outside",
        ))
        fig.add_hline(y=CONGESTION_THRESHOLD, line_dash="dash",
                      line_color="#F97316", annotation_text="Congestion Threshold (80%)")
        fig.update_layout(
            template="plotly_dark",
            paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
            font_color="white", height=400,
            title="Dock Occupancy by Time Window",
            yaxis_title="Occupancy Rate", xaxis_title="Time",
            yaxis_tickformat=".0%",
        )
        st.plotly_chart(fig, use_container_width=True)
    
    # Recommendations
    st.subheader("📋 Rescheduling Recommendations")
    recs = generate_reschedule_recommendations(date_str)
    
    if recs["recommendations"]:
        for i, r in enumerate(recs["recommendations"]):
            with st.expander(
                f"{'🔴' if r['move_score']>=4 else '🟡'} "
                f"{r['appointment_id']} — {r['carrier']}",
                expanded=(i == 0)
            ):
                col1, col2, col3 = st.columns(3)
                col1.write(f"**Current Time:** {r['current_time']}")
                col2.write(f"**Suggested:** {r['suggested_time'] or 'Needs review'}")
                col3.write(f"**Move Score:** {r['move_score']}/6")
                st.write(f"**Reasoning:** {r['reasoning']}")
                st.write(f"**Impact:** {r['expected_impact']}")
    else:
        st.success("✅ No congestion detected. Schedule looks healthy!")
    
    # Carrier reliability table
    st.subheader("📊 Carrier Reliability Overview")
    carriers = pd.read_csv(os.path.join(DATA_DIR, "carriers.csv"))
    
    fig = px.scatter(
        carriers, x="on_time_rate", y="avg_delay_mins",
        color="tier", size="avg_pallet_count",
        hover_data=["carrier_name"],
        title="Carrier Reliability Matrix",
        labels={"on_time_rate": "On-Time Rate", "avg_delay_mins": "Avg Delay (min)"},
        color_discrete_map={"premium": "#14B8A6", "standard": "#EAB308", "economy": "#EF4444"},
    )
    fig.update_layout(
        template="plotly_dark",
        paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
        font_color="white", height=400,
    )
    st.plotly_chart(fig, use_container_width=True)


# ─── TAB 3: TASK PRIORITIZATION ──────────────────────────────────

with tab_tasks:
    st.subheader("📋 Agent 2: Task Prioritization Analysis")
    
    # Priority score distribution
    scored = score_tasks(date_str)
    if scored["scored_tasks"]:
        df_scored = pd.DataFrame(scored["scored_tasks"])
        
        col1, col2 = st.columns(2)
        
        with col1:
            fig = px.histogram(
                df_scored, x="priority_score", color="urgency_level",
                nbins=20, title="Task Priority Score Distribution",
                color_discrete_map={
                    "CRITICAL": "#EF4444", "HIGH": "#F97316",
                    "MEDIUM": "#EAB308", "LOW": "#14B8A6"
                },
            )
            fig.update_layout(
                template="plotly_dark",
                paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
                font_color="white", height=380,
            )
            st.plotly_chart(fig, use_container_width=True)
        
        with col2:
            fig = px.scatter(
                df_scored, x="dwell_time_mins", y="priority_score",
                color="zone", symbol="task_type",
                title="Dwell Time vs Priority Score",
                labels={"dwell_time_mins": "Dwell Time (min)", "priority_score": "Priority Score"},
            )
            fig.add_hline(y=0.7, line_dash="dash", line_color="#EF4444",
                         annotation_text="Critical Threshold")
            fig.add_vline(x=DWELL_TIME_CRITICAL_MINS, line_dash="dash",
                         line_color="#F97316", annotation_text="Critical Dwell (90 min)")
            fig.update_layout(
                template="plotly_dark",
                paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
                font_color="white", height=380,
            )
            st.plotly_chart(fig, use_container_width=True)
    
    # Inbound surge predictions
    st.subheader("📡 Inbound Surge Predictions (from Agent 1)")
    inbound = get_inbound_predictions(date_str)
    if inbound["surges"]:
        for surge in inbound["surges"]:
            severity_color = "🔴" if surge["severity"] == "HIGH" else "🟡"
            st.warning(
                f"{severity_color} **Zone {surge['zone']} @ {surge['hour']}** — "
                f"{surge['expected_shipments']} shipments, {surge['expected_pallets']} pallets, "
                f"~{surge['estimated_tasks']} new tasks expected. "
                f"*{surge['recommendation']}*"
            )
    else:
        st.success("✅ No major inbound surges predicted.")
    
    # Exception isolation
    st.subheader("⚠️ Exception Task Analysis")
    exc = isolate_exceptions(date_str)
    if exc["total_exceptions"] > 0:
        exc_data = []
        for z, d in exc["by_zone"].items():
            if d["exception_tasks"] > 0:
                exc_data.append({
                    "Zone": f"Zone {z}",
                    "Exceptions": d["exception_tasks"],
                    "Queue Total": d["total_queue"],
                    "Blocking %": d["blocking_pct"],
                    "Impact": d["impact"],
                })
        if exc_data:
            st.dataframe(pd.DataFrame(exc_data), use_container_width=True)
        
        if exc["recommendations"]:
            for r in exc["recommendations"]:
                st.info(f"💡 **Zone {r['zone']}:** {r['description']} "
                       f"(+{r['expected_throughput_gain_pct']}% throughput)")
    else:
        st.success("✅ No exception tasks detected.")
    
    # Reprioritized queue (top 10)
    st.subheader("📊 Reprioritized Task Queue (Top 10)")
    if scored["scored_tasks"]:
        top_tasks = scored["scored_tasks"][:10]
        df_top = pd.DataFrame(top_tasks)
        display_cols = ["task_id", "task_type", "zone", "urgency_level",
                       "priority_score", "dwell_time_mins", "sla_tier"]
        st.dataframe(
            df_top[display_cols].style.background_gradient(
                subset=["priority_score"], cmap="YlOrRd"
            ),
            use_container_width=True,
        )


# ─── TAB 4: KPI IMPACT ───────────────────────────────────────────

with tab_kpis:
    st.subheader("📈 KPI Impact Analysis")
    
    # Before/After comparison
    improvements = kpi_impact.get("improvements", {})
    
    kpi_labels = {
        "carrier_wait_time_mins": "Carrier Wait Time (min)",
        "inbound_to_putaway_mins": "Inbound-to-Putaway (min)",
        "dock_utilization_pct": "Dock Utilization (%)",
        "task_queue_balance_cv": "Zone Balance (CV)",
        "sla_breach_rate_pct": "SLA Breach Rate (%)",
        "exception_resolution_mins": "Exception Resolution (min)",
    }
    
    before_vals = []
    after_vals = []
    labels = []
    for k, v in improvements.items():
        labels.append(kpi_labels.get(k, k))
        before_vals.append(v["before"])
        after_vals.append(v["after"])
    
    fig = go.Figure()
    fig.add_trace(go.Bar(name="Baseline", x=labels, y=before_vals,
                         marker_color="#EF4444", opacity=0.7))
    fig.add_trace(go.Bar(name="With Agents", x=labels, y=after_vals,
                         marker_color="#14B8A6"))
    fig.update_layout(
        template="plotly_dark",
        paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
        font_color="white", height=450, barmode="group",
        title="KPI Comparison: Baseline vs Agent-Optimized",
    )
    st.plotly_chart(fig, use_container_width=True)
    
    # Historical trend
    st.subheader("📉 30-Day Historical Trends")
    history = get_dock_performance_history(30)
    if history.get("daily_trend"):
        df_trend = pd.DataFrame(history["daily_trend"])
        df_trend["date"] = pd.to_datetime(df_trend["date"])
        
        fig = make_subplots(
            rows=2, cols=2,
            subplot_titles=["Carrier Wait Time", "Dock Utilization",
                          "Daily Appointments", "No-Shows"],
        )
        
        fig.add_trace(go.Scatter(x=df_trend["date"], y=df_trend["wait_mins"],
                                 mode="lines+markers", marker_color="#14B8A6",
                                 name="Wait Time"), row=1, col=1)
        fig.add_trace(go.Scatter(x=df_trend["date"], y=df_trend["utilization"],
                                 mode="lines+markers", marker_color="#F97316",
                                 name="Utilization"), row=1, col=2)
        fig.add_trace(go.Bar(x=df_trend["date"], y=df_trend["appointments"],
                             marker_color="#14B8A6", name="Appointments"), row=2, col=1)
        fig.add_trace(go.Bar(x=df_trend["date"], y=df_trend["no_shows"],
                             marker_color="#EF4444", name="No-Shows"), row=2, col=2)
        
        fig.update_layout(
            template="plotly_dark",
            paper_bgcolor="#0F1B2D", plot_bgcolor="#1A2744",
            font_color="white", height=500, showlegend=False,
        )
        st.plotly_chart(fig, use_container_width=True)
    
    # Period summary
    st.subheader("📊 6-Month Period Summary")
    period = compute_period_summary(SYNTH_START_DATE, SYNTH_END_DATE)
    if "metrics" in period:
        summary_data = []
        for metric, stats in period["metrics"].items():
            summary_data.append({
                "Metric": kpi_labels.get(metric.replace("avg_", "").replace("_mins", "_mins"), metric),
                "Mean": stats["mean"],
                "Median": stats["median"],
                "Min": stats["min"],
                "Max": stats["max"],
                "Trend": "📈" if stats["trend"] == "worsening" else "📉",
            })
        st.dataframe(pd.DataFrame(summary_data), use_container_width=True)


# ─── TAB 5: AGENT REASONING LOG ──────────────────────────────────

with tab_agent_log:
    st.subheader("🤖 Agent Reasoning Log")
    st.caption("Full step-by-step reasoning from both agents")
    
    if run_agents:
        with st.spinner("Running agent pipeline..."):
            result = run_pipeline(date_str, mode=agent_mode, provider=provider)
        st.session_state["pipeline_result"] = result
        st.success("✅ Pipeline complete!")
    
    if "pipeline_result" in st.session_state:
        result = st.session_state["pipeline_result"]
        
        # Executive summary
        st.markdown(result.get("executive_summary", "Run the pipeline to see results."))
        
        st.divider()
        
        # Agent 1 steps
        st.subheader("🚛 Agent 1: Dock Scheduling Steps")
        agent1 = result.get("agent1_dock_scheduling", {})
        
        if agent1.get("mode") == "rule_based":
            for step in agent1.get("analysis_steps", []):
                with st.expander(f"Step {step['step']}: {step['action']}", expanded=False):
                    st.write(step["finding"])
                    if "recommendations" in step:
                        for r in step["recommendations"]:
                            st.code(r)
        elif "reasoning" in agent1:
            st.markdown(agent1["reasoning"])
            if agent1.get("tool_calls"):
                st.write("**Tool Calls:**")
                for tc in agent1["tool_calls"]:
                    st.code(f"{tc['tool']}({tc['args']})")
        
        st.divider()
        
        # Agent 2 steps
        st.subheader("📋 Agent 2: Task Prioritization Steps")
        agent2 = result.get("agent2_task_prioritization", {})
        
        if agent2.get("mode") == "rule_based":
            for step in agent2.get("analysis_steps", []):
                with st.expander(f"Step {step['step']}: {step['action']}", expanded=False):
                    st.write(step["finding"])
                    if "top_5_tasks" in step:
                        st.dataframe(pd.DataFrame(step["top_5_tasks"]))
                    if "isolation_recommendations" in step:
                        for r in step["isolation_recommendations"]:
                            st.info(f"Zone {r['zone']}: {r['description']}")
                    if "surges" in step:
                        for s in step["surges"]:
                            st.warning(f"Zone {s['zone']} @ {s['hour']}: {s['recommendation']}")
        elif "reasoning" in agent2:
            st.markdown(agent2["reasoning"])
        
        st.divider()
        
        # All recommendations
        st.subheader("📋 All Recommendations")
        all_recs = result.get("all_recommendations", [])
        if all_recs:
            for r in all_recs:
                icon = "🚛" if "Dock" in r["source"] else "📋"
                st.markdown(
                    f"{icon} **[{r['source']}]** {r['description']}  \n"
                    f"*{r['reasoning']}*  \n"
                    f"**Impact:** {r['impact']}"
                )
                st.write("---")
    else:
        st.info("👈 Click **Run Agent Pipeline** in the sidebar to see agent reasoning.")
        
        # Show a preview with rule-based quick run
        st.subheader("Quick Preview (Rule-Based)")
        if st.button("🔍 Quick Analysis"):
            result = run_pipeline(date_str, mode="rule")
            st.session_state["pipeline_result"] = result
            st.rerun()
