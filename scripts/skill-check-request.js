const MODULE_ID = "skill-check-request";
const REQUEST_FLAG = "request";
const RESPONSE_FLAG = "response";
const ACTOR_RESPONSE_FLAG = "requestResponses";

Hooks.on("renderChatLog", (_app, html) => {
  if (!game.user.isGM) return;
  injectChatLaunchButton(normalizeElement(html));
});

Hooks.on("renderApplicationV2", (app, element) => {
  if (!game.user.isGM) return;
  if (app?.constructor?.name !== "ChatLog") return;
  injectChatLaunchButton(normalizeElement(element));
});

Hooks.on("renderChatMessage", (message, html) => {
  const request = getRequest(message);
  if (!request) return;
  renderRequestCard(message, request, normalizeElement(html));
});

Hooks.on("updateChatMessage", (message, changed) => {
  if (foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${REQUEST_FLAG}`)) {
    refreshRenderedMessage(message);
    return;
  }

  if (foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${RESPONSE_FLAG}`)) {
    refreshRequestMessageForResponse(message);
  }
});

Hooks.on("deleteChatMessage", (message) => {
  if (!message.getFlag(MODULE_ID, RESPONSE_FLAG)) return;
  refreshRequestMessageForResponse(message);
});

Hooks.on("updateActor", (_actor, changed) => {
  if (!foundry.utils.hasProperty(changed, `flags.${MODULE_ID}.${ACTOR_RESPONSE_FLAG}`)) return;
  refreshAllRequestMessages();
});

Hooks.once("ready", () => {
  document.addEventListener("click", onDocumentClick);
});

function injectChatLaunchButton(chatElement) {
  if (!chatElement?.isConnected) return;

  const form =
    chatElement.querySelector("form.chat-form") ??
    chatElement.querySelector("form") ??
    chatElement.querySelector(".chat-form");

  if (!form) return;
  if (form.querySelector(".scr-chat-launch-host")) return;

  const host = document.createElement("div");
  host.className = "scr-chat-launch-host";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "scr-launch-button";
  button.innerHTML = `<i class="fas fa-dice-d20"></i><span>${game.i18n.localize("SCR.Button.Launch")}</span>`;
  button.addEventListener("click", openRequestDialog);

  host.appendChild(button);
  form.appendChild(host);
}

function openRequestDialog() {
  const targets = getCandidateTargets();
  if (!targets.length) {
    ui.notifications.warn(game.i18n.localize("SCR.Dialog.NoTargets"));
    return;
  }

  const skills = getSkillOptions();
  const rollModeOptions = [
    { value: "publicroll", label: game.i18n.localize("SCR.RollMode.Public") },
    { value: "gmroll", label: game.i18n.localize("SCR.RollMode.Private") },
    { value: "blindroll", label: game.i18n.localize("SCR.RollMode.Blind") }
  ];

  const targetOptions = targets
    .map((target) => {
      const owners = target.ownerNames.join(", ");
      return `
        <label class="scr-target-option">
          <input type="checkbox" name="targetActorIds" value="${escapeAttribute(target.actorId)}" ${target.selected ? "checked" : ""}>
          <span>
            <span class="scr-target-name">${escapeHtml(target.actorName)}</span>
            <div class="scr-target-meta">${escapeHtml(owners)}</div>
          </span>
        </label>
      `;
    })
    .join("");

  const content = `
    <form class="scr-dialog-form">
      <div class="scr-dialog-grid">
        <label class="scr-dialog-field">
          <span>${game.i18n.localize("SCR.Dialog.Skill")}</span>
          <select name="skillId">
            ${skills
              .map((skill) => `<option value="${escapeAttribute(skill.id)}">${escapeHtml(skill.label)}</option>`)
              .join("")}
          </select>
        </label>
        <label class="scr-dialog-field">
          <span>${game.i18n.localize("SCR.Dialog.DC")}</span>
          <input type="number" name="dc" min="0" step="1" placeholder="15">
        </label>
      </div>
      <label class="scr-dialog-field">
        <span>${game.i18n.localize("SCR.Dialog.RollMode")}</span>
        <select name="rollMode">
          ${rollModeOptions
            .map((option) => `<option value="${escapeAttribute(option.value)}">${escapeHtml(option.label)}</option>`)
            .join("")}
        </select>
      </label>
      <label class="scr-dialog-field">
        <span>${game.i18n.localize("SCR.Dialog.Note")}</span>
        <textarea name="note" rows="2"></textarea>
      </label>
      <div class="scr-dialog-field">
        <span>${game.i18n.localize("SCR.Dialog.Targets")}</span>
        <div class="scr-target-meta">${game.i18n.localize("SCR.Dialog.TargetsHint")}</div>
        <div class="scr-dialog-targets">${targetOptions}</div>
      </div>
    </form>
  `;

  new Dialog({
    title: game.i18n.localize("SCR.Dialog.Title"),
    content,
    buttons: {
      create: {
        label: game.i18n.localize("SCR.Dialog.Create"),
        callback: (html) => createRequestMessage(html, targets)
      },
      cancel: {
        label: game.i18n.localize("SCR.Dialog.Cancel")
      }
    },
    default: "create"
  }).render(true);
}

async function createRequestMessage(html, availableTargets) {
  const form = html[0]?.querySelector("form");
  if (!form) return;

  const formData = new FormData(form);
  const selectedActorIds = formData.getAll("targetActorIds").map(String);
  if (!selectedActorIds.length) {
    ui.notifications.warn(game.i18n.localize("SCR.Notification.NoTargets"));
    return false;
  }

  const skillId = String(formData.get("skillId") ?? "");
  const dcValue = String(formData.get("dc") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();
  const rollMode = String(formData.get("rollMode") ?? "publicroll");

  const skillLabel = getSkillLabel(skillId);
  const targets = availableTargets.filter((target) => selectedActorIds.includes(target.actorId));
  if (!targets.length) {
    ui.notifications.warn(game.i18n.localize("SCR.Notification.NoTargets"));
    return false;
  }

  const request = {
    id: foundry.utils.randomID(),
    createdAt: Date.now(),
    createdBy: game.user.id,
    gmName: game.user.name,
    skillId,
    skillLabel,
    dc: dcValue === "" ? null : Number(dcValue),
    note,
    rollMode,
    targets
  };

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
    content: `<div data-scr-card-root="true"></div>`,
    flags: {
      [MODULE_ID]: {
        [REQUEST_FLAG]: request
      }
    }
  });

  ui.notifications.info(game.i18n.localize("SCR.Notification.Created"));
  return true;
}

function renderRequestCard(message, request, root) {
  if (!root) return;

  const content = root.querySelector(".message-content") ?? root;
  content.innerHTML = buildRequestMarkup(message, request);
}

function buildRequestMarkup(message, request) {
  const results = collectRequestResults(message, request);
  const pendingTargets = request.targets.filter((target) => !results[target.actorId]);
  const completedTargets = request.targets.filter((target) => results[target.actorId]);
  const playerTargets = getRollableTargetsForUser(request, game.user);

  const meta = [
    request.dc != null
      ? `<span>${game.i18n.format("SCR.Card.DC", { dc: request.dc })}</span>`
      : "",
    `<span>${game.i18n.format("SCR.Card.Visibility", { mode: escapeHtml(getRollModeLabel(request.rollMode)) })}</span>`
  ]
    .filter(Boolean)
    .join("");

  const note = request.note
    ? `<div class="scr-note">${game.i18n.format("SCR.Card.Note", { note: escapeHtml(request.note) })}</div>`
    : "";

  const pending = renderTargetSection(
    game.i18n.localize("SCR.Card.TargetsPending"),
    pendingTargets,
    results,
    request,
    false
  );
  const complete = renderTargetSection(
    game.i18n.localize("SCR.Card.TargetsComplete"),
    completedTargets,
    results,
    request,
    true
  );
  const playerActions = renderPlayerActions(message, request, playerTargets, results);

  return `
    <section class="scr-card" data-scr-message-id="${escapeAttribute(message.id)}">
      <header class="scr-card-header">
        <div class="scr-card-title">${game.i18n.format("SCR.Card.Title", {
          gm: escapeHtml(request.gmName),
          skill: escapeHtml(request.skillLabel)
        })}</div>
        <div class="scr-card-meta">${meta}</div>
        ${note}
      </header>
      <div class="scr-card-body">
        ${playerActions}
        ${pending}
        ${complete}
      </div>
    </section>
  `;
}

function renderTargetSection(title, targets, results, request, completed) {
  if (!targets.length && !completed) {
    return `<section class="scr-card-section"><div class="scr-card-label">${escapeHtml(title)}</div><div class="scr-empty">${game.i18n.localize("SCR.Card.AllDone")}</div></section>`;
  }

  if (!targets.length) return "";

  const rows = targets
    .map((target) => renderTargetRow(target, results[target.actorId], request, completed))
    .join("");

  return `
    <section class="scr-card-section">
      <div class="scr-card-label">${escapeHtml(title)}</div>
      <div class="scr-target-list">${rows}</div>
    </section>
  `;
}

function renderTargetRow(target, result, request, completed) {
  const visibility = canUserSeeResult(request, result, game.user);

  let badgeClass = "is-pending";
  let rowClass = "";
  let badgeText = game.i18n.localize("SCR.Card.RollMissing");
  let detail = "";

  if (completed && result) {
    badgeClass = getResultBadgeClass(request, result);
    rowClass = getResultRowClass(request, result);
    badgeText = getResultBadgeText(request, result);
    detail = visibility ? renderResultDetail(request, result) : "";
  }

  return `
    <div class="scr-target-row ${rowClass}">
      <div>
        <div class="scr-target-name">${escapeHtml(target.actorName)}</div>
        ${detail}
      </div>
      <span class="scr-status ${badgeClass}">${escapeHtml(badgeText)}</span>
    </div>
  `;
}

function renderResultDetail(request, result) {
  const parts = [];
  if (Number.isFinite(result.total)) parts.push(String(result.total));
  parts.push(game.i18n.localize(`SCR.ResultMode.${result.choice ?? "normal"}`));
  if (request.dc != null && result.success === true) parts.push(game.i18n.localize("SCR.Card.Success"));
  if (request.dc != null && result.success === false) parts.push(game.i18n.localize("SCR.Card.Failure"));

  return `<div class="scr-target-meta">${escapeHtml(parts.join(" • "))}</div>`;
}

function renderPlayerActions(message, request, targets, results) {
  if (!targets.length) return "";

  const rows = targets
    .map((target) => {
      const existing = results[target.actorId];
      const isDone = Boolean(existing);
      const title = target.actorName === game.user.character?.name
        ? game.i18n.localize("SCR.Card.You")
        : target.actorName;

      if (isDone) {
        return `
          <div class="scr-player-row">
            <div>
              <div class="scr-target-name">${escapeHtml(title)}</div>
              <div class="scr-target-meta">${game.i18n.localize("SCR.Card.RollSubmitted")}</div>
            </div>
            <span class="scr-status is-done">${escapeHtml(getResultBadgeText(request, existing))}</span>
          </div>
        `;
      }

      return `
          <div class="scr-player-row">
            <div>
              <div class="scr-target-name">${escapeHtml(title)}</div>
              <div class="scr-target-meta">${game.i18n.localize("SCR.Card.RollPrompt")}</div>
            </div>
            <div class="scr-roll-buttons">
              ${renderRollButton(message.id, target.actorId)}
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <section class="scr-card-section">
      <div class="scr-card-label">${escapeHtml(request.skillLabel)}</div>
      <div class="scr-player-actions">${rows}</div>
    </section>
  `;
}

function renderRollButton(messageId, actorId) {
  return `
    <button
      type="button"
      class="scr-roll-button"
      data-scr-action="roll"
      data-message-id="${escapeAttribute(messageId)}"
      data-actor-id="${escapeAttribute(actorId)}"
    >${escapeHtml(game.i18n.localize("SCR.Card.RollNow"))}</button>
  `;
}

async function onDocumentClick(event) {
  const button = event.target?.closest?.("[data-scr-action='roll']");
  if (!button) return;

  event.preventDefault();
  event.stopPropagation();

  const messageId = button.dataset.messageId;
  const actorId = button.dataset.actorId;
  if (!messageId || !actorId) return;

  const message = game.messages?.get(messageId);
  const request = getRequest(message);
  if (!message || !request) return;

  button.disabled = true;
  try {
    await submitRequestedRoll(message, request, actorId);
  } finally {
    button.disabled = false;
  }
}

async function submitRequestedRoll(message, request, actorId) {
  const actor = game.actors?.get(actorId);
  const target = request.targets.find((entry) => entry.actorId === actorId);
  if (!actor || !target) return;

  if (!userCanRollTarget(target, game.user)) {
    ui.notifications.warn(game.i18n.localize("SCR.Notification.NoPermission"));
    return;
  }

  const existingResult = collectRequestResults(message, request)[actorId];
  if (existingResult) {
    ui.notifications.warn(game.i18n.format("SCR.Notification.AlreadyRolled", { actor: actor.name }));
    return;
  }

  const rollContext = await performSkillRoll(actor, message, request);
  const roll = rollContext?.roll;
  if (!roll) {
    ui.notifications.error(game.i18n.localize("SCR.Notification.RollFailed"));
    return;
  }

  const primaryRoll = Array.isArray(roll) ? roll[0] : roll;
  const total = Number.isFinite(Number(primaryRoll?.total)) ? Number(primaryRoll.total) : null;
  const success = request.dc != null && total != null ? total >= request.dc : null;
  const response = {
    requestMessageId: message.id,
    requestId: request.id,
    actorId,
    actorName: actor.name,
    userId: game.user.id,
    total,
    choice: inferRollChoice(primaryRoll),
    rollMode: request.rollMode,
    success,
    rolledAt: Date.now()
  };

  const storedResponses = foundry.utils.deepClone(actor.getFlag(MODULE_ID, ACTOR_RESPONSE_FLAG) ?? {});
  storedResponses[request.id] = response;
  await actor.setFlag(MODULE_ID, ACTOR_RESPONSE_FLAG, storedResponses);

  ui.notifications.info(game.i18n.format("SCR.Notification.RollSent", { actor: actor.name }));
}

async function performSkillRoll(actor, _requestMessage, request) {
  const config = { skill: request.skillId };
  const dialog = {};
  const message = {
    create: false,
    rollMode: request.rollMode,
    data: {
      speaker: ChatMessage.getSpeaker({ actor }),
      flavor: buildRollFlavor(request, actor)
    }
  };

  if (typeof actor.rollSkill === "function") {
    const roll = await actor.rollSkill(config, dialog, message);
    return { roll };
  }

  const fallback = foundry.utils.getProperty(actor, `system.skills.${request.skillId}`);
  if (typeof fallback?.roll === "function") {
    const roll = await fallback.roll({ ...config, ...message.data, rollMode: request.rollMode, create: false });
    return { roll };
  }

  return null;
}

function buildRollFlavor(request, actor) {
  const parts = [
    `${actor.name}: ${request.skillLabel}`,
    request.dc != null ? game.i18n.format("SCR.Card.DC", { dc: request.dc }) : ""
  ].filter(Boolean);

  return parts.join(" | ");
}

function getCandidateTargets() {
  const selectedIds = new Set(getSelectedTokenActorIds());
  const targets = getTargetsFromPlayerOwnedActors();

  if (!targets.length) return [];

  const hasSelected = selectedIds.size > 0;
  for (const target of targets) {
    target.selected = hasSelected ? selectedIds.has(target.actorId) : true;
  }

  return targets;
}

function getSelectedTokenActorIds() {
  const ids = new Set();
  for (const token of canvas?.tokens?.controlled ?? []) {
    if (token.actor?.id) ids.add(token.actor.id);
  }
  return [...ids];
}

function getTargetsFromPlayerOwnedActors() {
  const map = new Map();

  for (const actor of game.actors ?? []) {
    if (!actor?.id) continue;
    if (!actor.hasPlayerOwner) continue;

    const target = buildTargetEntry(actor);
    if (!target) continue;
    map.set(target.actorId, target);
  }

  return [...map.values()].sort((left, right) => left.actorName.localeCompare(right.actorName, game.i18n.lang));
}

function buildTargetEntry(actor) {
  const owners = getNonGMOwners(actor);
  if (!owners.length) return null;

  return {
    actorId: actor.id,
    actorName: actor.name,
    ownerIds: owners.map((user) => user.id),
    ownerNames: owners.map((user) => user.name),
    selected: false
  };
}

function getNonGMOwners(actor) {
  return (game.users ?? []).filter(
    (user) =>
      !user.isGM &&
      actor.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)
  );
}

function getSkillLabel(skillId) {
  return getSkillOptions().find((skill) => skill.id === skillId)?.label ?? skillId;
}

function getRollModeLabel(rollMode) {
  if (rollMode === "blindroll") return game.i18n.localize("SCR.RollMode.Blind");
  if (rollMode === "gmroll") return game.i18n.localize("SCR.RollMode.Private");
  return game.i18n.localize("SCR.RollMode.Public");
}

function getRollableTargetsForUser(request, user) {
  if (user.isGM) return [];
  return request.targets.filter((target) => userCanRollTarget(target, user));
}

function userCanRollTarget(target, user) {
  return target.ownerIds.includes(user.id);
}

function canUserSeeResult(request, result, user) {
  if (!result) return false;
  if (user.isGM) return true;
  if (result.userId === user.id) return true;
  return request.rollMode === "publicroll";
}

function getResultBadgeClass(request, result) {
  if (request.dc != null && result.success === true) return "is-success";
  if (request.dc != null && result.success === false) return "is-failure";
  return "is-done";
}

function getResultBadgeText(request, result) {
  if (request.dc != null && result.success === true) return game.i18n.localize("SCR.Card.Success");
  if (request.dc != null && result.success === false) return game.i18n.localize("SCR.Card.Failure");
  return game.i18n.localize("SCR.Card.RollSubmitted");
}

function getResultRowClass(request, result) {
  if (request.dc != null && result.success === true) return "is-success";
  if (request.dc != null && result.success === false) return "is-failure";
  return "is-done";
}

function getRequest(message) {
  return message?.getFlag(MODULE_ID, REQUEST_FLAG) ?? null;
}

function getResponse(message) {
  return message?.getFlag(MODULE_ID, RESPONSE_FLAG) ?? null;
}

function collectRequestResults(message, request) {
  const results = {};

  for (const target of request.targets ?? []) {
    const actor = game.actors?.get(target.actorId);
    const actorResponse = actor?.getFlag(MODULE_ID, ACTOR_RESPONSE_FLAG)?.[request.id];
    if (actorResponse) results[target.actorId] = actorResponse;
  }

  for (const chatMessage of game.messages?.contents ?? []) {
    const response = getResponse(chatMessage);
    if (!response) continue;
    if (response.requestId !== request.id && response.requestMessageId !== message.id) continue;

    const current = results[response.actorId];
    if (!current || Number(response.rolledAt) > Number(current.rolledAt)) {
      results[response.actorId] = response;
    }
  }

  return results;
}

function refreshRenderedMessage(message) {
  for (const element of document.querySelectorAll(`[data-scr-message-id="${cssEscape(message.id)}"]`)) {
    renderRequestCard(message, getRequest(message), element);
  }
}

function refreshRequestMessageForResponse(message) {
  const response = getResponse(message);
  if (!response) return;

  const requestMessage = game.messages?.get(response.requestMessageId);
  if (requestMessage) refreshRenderedMessage(requestMessage);
}

function refreshAllRequestMessages() {
  for (const message of game.messages?.contents ?? []) {
    if (!getRequest(message)) continue;
    refreshRenderedMessage(message);
  }
}

function normalizeElement(value) {
  if (value instanceof HTMLElement) return value;
  if (value?.[0] instanceof HTMLElement) return value[0];
  if (value?.element instanceof HTMLElement) return value.element;
  if (value?.element?.[0] instanceof HTMLElement) return value.element[0];
  return null;
}

function getSkillOptions() {
  const skills = Object.entries(CONFIG.DND5E?.skills ?? {}).map(([id, data]) => ({
    id,
    label: game.i18n.has(data.label) ? game.i18n.localize(data.label) : data.label ?? id
  }));

  skills.sort((left, right) => left.label.localeCompare(right.label, game.i18n.lang));
  return skills;
}

function inferRollChoice(roll) {
  const options = roll?.options ?? {};
  if (options.advantage) return "advantage";
  if (options.disadvantage) return "disadvantage";
  return "normal";
}

function cssEscape(value) {
  return globalThis.CSS?.escape ? CSS.escape(value) : String(value).replaceAll('"', '\\"');
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}
