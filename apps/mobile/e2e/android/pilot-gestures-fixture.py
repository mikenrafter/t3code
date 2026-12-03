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
