import { randomUUID } from "node:crypto";

import { expect, test } from "../fixtures";
import {
  deleteConversation,
  deleteDocument,
  loginAs,
  sendDocumentChat,
  uploadAndConfirmDocument
} from "./helpers";

const USERS = ["demo-admin", "demo-team-a-user", "demo-team-b-user"];

test("concurrent chat requests read only each user's attached documents", async ({ browser, llm }) => {
  const contexts: Array<{ page: import("@playwright/test").Page; documents: string[]; conversationId: string }> = [];
  try {
    for (const username of USERS) {
      const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const page = await context.newPage();
      contexts.push({ page, documents: [], conversationId: randomUUID() });
      await loginAs(page, username);
    }

    const documentTexts = contexts.map((_, userIndex) =>
      [0, 1].map(documentIndex => `E2E-${usernameToken(userIndex)}-document-${documentIndex}-verified-content`)
    );
    for (const [userIndex, user] of contexts.entries()) {
      for (const [documentIndex, text] of documentTexts[userIndex].entries()) {
        user.documents.push(await uploadAndConfirmDocument(user.page, `parallel-${userIndex}-${documentIndex}.txt`, text));
      }
    }

    const questions = contexts.map((_, index) => `Read my two private documents ${index}`);
    await Promise.all(
      contexts.map((user, index) =>
        llm.expectReply(questions[index], {
          toolCalls: user.documents.map(documentId => ({
            name: "read_file",
            args: { file_path: `/documents/${documentId}.txt` }
          })),
          reply: `Both documents for user ${index} were read.`
        })
      )
    );

    const responses = await Promise.all(
      contexts.map((user, index) =>
        sendDocumentChat(user.page, llm.messageWithToken(questions[index]), user.conversationId, user.documents)
      )
    );
    const bodies = await Promise.all(responses.map(response => response.text()));
    for (const [index, response] of responses.entries()) {
      expect(response.status(), bodies[index]).toBe(200);
      expect(bodies[index]).toContain('"type":"RUN_FINISHED"');
    }

    const modelRequests = await Promise.all(questions.map(question => llm.requestFor(question)));
    for (const [userIndex, requests] of modelRequests.entries()) {
      const recordedMessages = requests.flatMap(request => request.messages);
      const serializedMessages = JSON.stringify(recordedMessages);
      for (const ownText of documentTexts[userIndex]) {
        expect(
          recordedMessages.some(
            message =>
              message.role === "tool" && (JSON.stringify(message.content ?? "") ?? "").includes(ownText)
          ),
          `Expected a tool result containing this user's document text: ${ownText}`
        ).toBe(true);
      }
      for (const [otherIndex, otherTexts] of documentTexts.entries()) {
        if (otherIndex === userIndex) continue;
        for (const otherText of otherTexts) expect(serializedMessages).not.toContain(otherText);
      }
    }
  } finally {
    await Promise.all(
      contexts.map(async user => {
        await deleteConversation(user.page, user.conversationId).catch(() => {});
        await Promise.all(user.documents.map(documentId => deleteDocument(user.page, documentId).catch(() => {})));
        await user.page.context().close();
      })
    );
  }
});

function usernameToken(index: number): string {
  return USERS[index].replaceAll("-", "_");
}
