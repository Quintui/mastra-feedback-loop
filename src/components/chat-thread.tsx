"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type ToolUIPart } from "ai";
import { MessageSquare } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { MessageFeedback } from "@/components/message-feedback";
import type { ChatMessageMetadata, TraceFeedback } from "@/lib/chat";

/**
 * One conversation. The page keys this on `threadId`, so switching threads
 * remounts it and no state leaks between conversations.
 */
export function ChatThread({
  onActivity,
  threadId,
}: {
  /** Fires when a reply completes, so the sidebar can pick up the new thread. */
  onActivity: () => void;
  threadId: string;
}) {
  const transport = useMemo(
    // `threadId` rides along in the request body — the chat route needs it to
    // pick the thread rather than reading a hardcoded constant.
    () => new DefaultChatTransport({ api: "/api/chat", body: { threadId } }),
    [threadId],
  );

  const { messages, setMessages, sendMessage, status } = useChat({
    transport,
    onFinish: onActivity,
  });

  const [feedback, setFeedback] = useState<Record<string, TraceFeedback>>({});

  // Hydrate from Mastra memory so the thread survives a page reload. History and
  // feedback are applied in the same tick, so a restored message never renders
  // before the vote that belongs to it is known.
  useEffect(() => {
    const query = `?threadId=${encodeURIComponent(threadId)}`;

    Promise.all([
      fetch(`/api/chat${query}`).then((res) => res.json()),
      fetch(`/api/feedback${query}`).then((res) => res.json()),
    ])
      .then(([history, recorded]) => {
        setFeedback(recorded ?? {});
        if (Array.isArray(history) && history.length > 0) {
          setMessages(history);
        }
      })
      .catch(() => {
        // New thread — nothing stored yet.
      });
  }, [setMessages, threadId]);

  const handleSubmit = (message: PromptInputMessage) => {
    if (!message.text.trim()) return;
    sendMessage({ text: message.text });
  };

  return (
    <>
      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 && (
            <ConversationEmptyState
              description="Ask anything. Try the weather in a city to see a tool call."
              icon={<MessageSquare className="size-6" />}
              title="Start the conversation"
            />
          )}

          {messages.map((message) => {
            const traceId = (message.metadata as ChatMessageMetadata | undefined)
              ?.traceId;

            return (
              <Message from={message.role} key={message.id}>
                <MessageContent>
                  {message.parts?.map((part, index) => {
                    if (part.type === "text") {
                      return (
                        <MessageResponse key={`${message.id}-${index}`}>
                          {part.text}
                        </MessageResponse>
                      );
                    }

                    if (part.type?.startsWith("tool-")) {
                      const toolPart = part as ToolUIPart;
                      return (
                        <Tool key={`${message.id}-${index}`}>
                          <ToolHeader
                            className="cursor-pointer"
                            state={toolPart.state ?? "output-available"}
                            type={toolPart.type}
                          />
                          <ToolContent>
                            <ToolInput input={toolPart.input ?? {}} />
                            <ToolOutput
                              errorText={toolPart.errorText}
                              output={toolPart.output}
                            />
                          </ToolContent>
                        </Tool>
                      );
                    }

                    return null;
                  })}
                </MessageContent>

                {message.role === "assistant" && (
                  <MessageFeedback
                    existing={traceId ? feedback[traceId] : undefined}
                    traceId={traceId}
                  />
                )}
              </Message>
            );
          })}

          <ConversationScrollButton />
        </ConversationContent>
      </Conversation>

      <PromptInput onSubmit={handleSubmit}>
        <PromptInputBody>
          <PromptInputTextarea placeholder="Type your message..." />
        </PromptInputBody>
        <PromptInputFooter>
          <div />
          <PromptInputSubmit status={status} />
        </PromptInputFooter>
      </PromptInput>
    </>
  );
}
