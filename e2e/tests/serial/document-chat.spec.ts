import { randomUUID } from "node:crypto";

import { deleteConversation, deleteDocument, sendDocumentChat, uploadAndConfirmDocument } from "../documents/helpers";
import {
  APP_ROLE,
  CHECKPOINTS_DB,
  countPoolSessions,
  countRoleSessions,
  expect,
  liftRoleConnections,
  refusalConnectionLimit,
  restrictRoleConnections,
  test
} from "./helpers";

test("a chat reads its documents while the database refuses new connections", async ({ page, llm }) => {
  await page.goto("/");
  const documents: string[] = [];
  const conversations: string[] = [];
  const ask = async (question: string) => {
    await llm.expectReply(question, { reply: `Answer to: ${question}` });
    conversations.push(randomUUID());
    const response = await sendDocumentChat(page, llm.messageWithToken(question), conversations.at(-1)!, documents);
    return { status: response.status(), body: await response.text() };
  };
  try {
    for (const index of [0, 1, 2]) {
      documents.push(await uploadAndConfirmDocument(page, `limit-${index}.txt`, `connection limit text ${index}`));
    }
    // Opens every pooled connection a chat needs before the limit is set.
    expect((await ask("Warm up")).status).toBe(200);
    await expect.poll(() => countPoolSessions(CHECKPOINTS_DB, "mucgpt-document-lock")).toBe(0);

    const sessions = await countRoleSessions(CHECKPOINTS_DB, APP_ROLE.store);
    await restrictRoleConnections(CHECKPOINTS_DB, APP_ROLE.store, refusalConnectionLimit(sessions));

    const limited = await ask("Read while limited");
    expect(limited.status, limited.body).toBe(200);
    expect(limited.body).toContain('"type":"RUN_FINISHED"');
  } finally {
    await liftRoleConnections(CHECKPOINTS_DB, APP_ROLE.store);
    for (const id of conversations) await deleteConversation(page, id).catch(() => {});
    for (const id of documents) await deleteDocument(page, id).catch(() => {});
  }
});
