import test from "node:test";
import assert from "node:assert/strict";
import {
  captureNotificationRows,
  restoreNotificationRows,
  updateNotificationRows,
} from "../../lib/data/notificationInbox";
import type { AppNotification } from "../../lib/types";

const item = (id: string, day: string, isGlobal?: boolean, read = false): AppNotification => ({
  id, title: id, message: id, type: "info", date: "2026-12-" + day + "T00:00:00.000Z", read, isGlobal,
});

test("supprime instantanément une alerte personnelle sans supprimer d’annonces ou de lignes inconnues", () => {
  const first = item("first", "20", false);
  const global = item("global", "19", true);
  const unclassified = item("unclassified", "18");
  const rows = [first, global, unclassified];
  const ids = new Set(rows.map(row => row.id));
  assert.deepEqual(captureNotificationRows(rows, ids, "delete").map(({ row }) => row.id), ["first"]);
  assert.deepEqual(updateNotificationRows(rows, ids, "delete"), [global, unclassified]);
});

test("une erreur de suppression rétablit uniquement la ligne perdue en conservant les alertes arrivées entre-temps", () => {
  const first = item("first", "20", false);
  const next = item("next", "19", false);
  const newest = item("newest", "21", false);
  const saved = captureNotificationRows([first, next], new Set([first.id]), "delete");
  assert.deepEqual(restoreNotificationRows([newest, next], saved, "delete"), [newest, first, next]);
  assert.deepEqual(restoreNotificationRows([newest, first, next], saved, "delete"), [newest, first, next]);
});

test("une lecture partielle réussie conserve les lectures confirmées et le nouveau contenu après restauration", () => {
  const first = item("first", "20", false);
  const next = item("next", "19", false);
  const global = item("global", "18", true);
  const ids = new Set([first.id, next.id, global.id]);
  const snapshots = captureNotificationRows([first, next, global], ids, "read");
  const optimistic = updateNotificationRows([first, next, global], ids, "read");
  const withNewerContent = [{ ...optimistic[0], message: "nouveau texte" }, ...optimistic.slice(1)];
  const rolledBack = restoreNotificationRows(withNewerContent, [snapshots[0]], "read");
  assert.deepEqual(rolledBack.map(row => row.read), [false, true, false]);
  assert.equal(rolledBack[0].message, "nouveau texte");
  assert.deepEqual(restoreNotificationRows(optimistic.slice(1), [snapshots[0]], "read"), optimistic.slice(1));
});

import {isUnreadPersonal,orderNotifications,groupNotifications,formatNotificationDate,notificationBadge} from "../../lib/data/notificationInbox";

test("affichage: tri non mutatif, sections par jour UTC et compte personnel seul",()=>{
  const older=item("older","25",false), shared=item("shared","27",true), personal=item("personal","28",false);
  const unknown={...item("unknown","26"),date:"?"};
  const input=[shared,unknown,older,personal];
  const sorted=orderNotifications(input);
  assert.deepEqual(sorted.map(n=>n.id),["personal","shared","older","unknown"]);
  assert.equal(input[0].id,"shared");
  assert.deepEqual(sorted.filter(isUnreadPersonal).map(n=>n.id),["personal","older"]);
  const groups=groupNotifications(sorted,Date.parse("2026-12-28T22:00:00Z"));
  assert.deepEqual(groups.map(g=>g.rows.map(n=>n.id)),[["personal"],["shared"],["older","unknown"]]);
  assert.equal(formatNotificationDate("?"),"Date indisponible");
  assert.equal(notificationBadge(100),"99+");
  assert.equal(notificationBadge(9),"9");
});
