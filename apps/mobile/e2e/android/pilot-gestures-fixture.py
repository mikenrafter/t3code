"""Seed a migrated, disposable T3 home for pilot-gestures.e2e.sh."""

import json
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path


def insert(db, table, **fields):
    columns = ", ".join(fields)
    values = ", ".join("?" for _ in fields)
    db.execute(f"INSERT INTO {table} ({columns}) VALUES ({values})", tuple(fields.values()))


base = Path(sys.argv[1])
workspace = base / "workspace"
workspace.mkdir(exist_ok=True)
stamp = datetime.now(timezone.utc)
panels_mode = sys.argv[2] if len(sys.argv) > 2 else ""
with_written_panels = panels_mode == "panels"
with_queue = panels_mode in ("panels", "derived-panels")
project = "pilot"
model = dict(instanceId="codex", model="gpt-5.4")
prefix = "orchestration_v2_projection_"

if sys.argv[2:] == ["clear-alpha-question"]:
    with sqlite3.connect(base / "userdata" / "statev2.sqlite") as db:
        db.execute(f"DELETE FROM {prefix}runtime_requests WHERE thread_id = 'pilot-0'")
        db.execute(f"DELETE FROM {prefix}turn_items WHERE turn_item_id = 'pilot-0-item-0'")
    sys.exit(0)


def time_at(minutes):
    return (stamp + timedelta(minutes=minutes)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def turn_item(db, thread_id, ordinal, kind, status, at, **fields):
    item_id = f"{thread_id}-item-{ordinal}"
    item = dict(
        id=item_id, threadId=thread_id, runId=None, nodeId=None,
        providerThreadId=None, providerTurnId=None, nativeItemRef=None,
        parentItemId=None, ordinal=ordinal, status=status, title=None,
        startedAt=at, completedAt=at if status == "completed" else None,
        updatedAt=at, type=kind,
    )
    item.update(fields)
    insert(
        db, prefix + "turn_items", turn_item_id=item_id, thread_id=thread_id,
        node_id=item["nodeId"], ordinal=ordinal, type=kind, status=status,
        updated_at=at, payload_json=json.dumps(item),
    )


def insert_working_run(db):
    run = dict(
        id="pilot-panels-run", threadId="pilot-0", ordinal=1,
        providerInstanceId="codex", modelSelection=model, providerThreadId=None,
        userMessageId="pilot-0-message-1", rootNodeId=None, activeAttemptId=None,
        status="running", requestedAt=time_at(-42), startedAt=time_at(-42),
        completedAt=None, checkpointId=None, contextHandoffId=None,
    )
    insert(
        db, prefix + "runs", run_id=run["id"], thread_id="pilot-0", ordinal=1,
        provider="codex", status=run["status"], requested_at=run["requestedAt"],
        payload_json=json.dumps(run),
    )


if sys.argv[2:] == ["working-run"]:
    # WHY: startup recovery cancels a run seeded before the server starts, so this
    # one is added to the live database after startup and the app reads it on pairing.
    with sqlite3.connect(base / "userdata" / "statev2.sqlite", timeout=30) as db:
        insert_working_run(db)
    sys.exit(0)


with sqlite3.connect(base / "userdata" / "statev2.sqlite") as db:
    insert(
        db, "projection_projects", project_id=project, title="Pilot Project",
        workspace_root=str(workspace), scripts_json="[]", created_at=time_at(-120),
        updated_at=time_at(-1), default_model_selection_json=json.dumps(model),
    )
    for number, title in enumerate(("Pilot Alpha", "Pilot Bravo", "Pilot Charlie")):
        thread_id = f"pilot-{number}"
        updated = time_at(-1 - number)
        thread = dict(
            createdBy="system", creationSource="server", id=thread_id,
            projectId=project, title=title, providerInstanceId="codex",
            modelSelection=model, runtimeMode="full-access", interactionMode="default",
            branch=None, worktreePath=None, linkedPullRequest=None, pullRequests=[],
            branchPullRequest=None, activeProviderThreadId=None, historyOrigin="v1_import",
            lineage=dict(parentThreadId=None, relationshipToParent=None, rootThreadId=thread_id),
            forkedFrom=None, createdAt=time_at(-100), updatedAt=updated, archivedAt=None,
            settledOverride=None, settledAt=None, unsettledAt=None, snoozedUntil=None,
            snoozedAt=None, pinnedAt=None, autoSettleDisabledAt=None, pinOrderKey=None,
            activeOrderKey=None, lastVisitedAt=None, deletedAt=None,
        )
        if with_queue and number == 0:
            thread["workQueue"] = dict(version=1, items=[
                dict(id="spec", text="Spec gate", status="done"),
                dict(id="red", text="Red tests", status="done"),
                dict(id="green", text="Green", status="done"),
                dict(id="review", text="Review round 2", status="doing"),
                dict(id="verify", text="Try APK build", status="waiting_on_owner"),
                dict(id="hardening", text="Hardening", status="todo"),
            ])
        if with_written_panels and number < 2:
            panel_specs = (
                ("estimate", "agentpace", "APK estimate", "Fresh APK", "APK for thread panels", 10, True, True,
                 dict(startedAt=time_at(-42), p50At=time_at(26), p80At=time_at(56), nowPhase="APK", behindS=720)),
                ("waiting", "vigil", "Running now", "Sol fix", "Session hold", 30, True, True,
                 dict(label="Sol fix", startedAt=time_at(-6), expectEndAt=time_at(21), next="APK build")
                 if number == 0 else dict(label="Idle", startedAt=time_at(-41))),
                ("review", "review-ledger", "Review", "R2 meets bar", "Review ledger", 40, False, False,
                 dict(axes=["Correctness", "Security", "Tests", "Perf", "Simplicity"], bar=[8, 8, 7, 7, 6],
                      rounds=[dict(name="R1", scores=[6, 8, 5, 7, 6]), dict(name="R2", scores=[8, 9, 8, 8, 7])],
                      open=1)),
            )
            thread["panels"] = []
            for kind, source, panel_title, short, heading, order, bar, inbox, payload in panel_specs:
                path = workspace / f"{thread_id}-{kind}.html"
                path.write_text(
                    f'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">'
                    f'<title>{heading}</title><h2 id="heading">Loading fixture</h2>'
                    f'<script>document.getElementById("heading").textContent = {json.dumps(heading)};</script>'
                    '<a href="/.well-known/t3/environment">Leave this panel</a>',
                    encoding="utf-8",
                )
                stat = path.stat()
                insert(
                    db, "orchestration_v2_panel_files", thread_id=thread_id, panel_key=kind,
                    realpath=str(path.resolve()), dev=str(stat.st_dev), ino=str(stat.st_ino),
                )
                thread["panels"].append(dict(
                    kind=kind, key=kind, source=source, title=panel_title, short=short, data=payload,
                    updatedAt=time_at(0 if number == 0 else -41), html=dict(path=str(path)),
                    placement=dict(order=order, bar=bar, inbox=inbox),
                ))
        insert(
            db, prefix + "threads", thread_id=thread_id, project_id=project, title=title,
            default_provider="codex", provider_instance_id="codex", runtime_mode="full-access",
            interaction_mode="default", created_at=thread["createdAt"], updated_at=updated,
            payload_json=json.dumps(thread),
        )
        question_at = time_at(-90)
        request_id = f"{thread_id}-question"
        node_id = f"{thread_id}-node"
        request = dict(
            id=request_id, nodeId=node_id, providerTurnId=None, nativeRequestRef=None,
            kind="user_input", status="pending", responseCapability=dict(type="message"),
            createdAt=question_at, resolvedAt=None,
        )
        insert(
            db, prefix + "runtime_requests", runtime_request_id=request_id, thread_id=thread_id,
            node_id=node_id, kind="user_input", status="pending", created_at=question_at,
            payload_json=json.dumps(request),
        )
        turn_item(
            db, thread_id, 0, "user_input_request", "waiting", question_at,
            nodeId=node_id, requestId=request_id, urgency="waiting", responseMode="message",
            questions=[dict(
                id="release", header="Release", question=f"Approve {title}?",
                options=[dict(label="Continue", description="Proceed with the checks"),
                         dict(label="Wait", description="Hold this release")],
            )],
        )
        for ordinal in range(1, 31 if number == 0 else 4):
            at = time_at(-88 + ordinal)
            message_id = f"{thread_id}-message-{ordinal}"
            if ordinal % 3 == 1:
                turn_item(
                    db, thread_id, ordinal, "user_message", "completed", at,
                    messageId=message_id, createdBy="user", creationSource="server",
                    inputIntent="turn_start", text=f"Check-in {ordinal:02d}", attachments=[],
                )
            else:
                turn_item(
                    db, thread_id, ordinal, "assistant_message", "completed", at,
                    messageId=message_id, streaming=False,
                    text=f"Rehearsal {ordinal:02d}. Verify the device is connected and check the release log.",
                )
