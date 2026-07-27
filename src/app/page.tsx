"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type ToolUIPart } from "ai";
import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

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
import { buttonVariants } from "@/components/ui/button";
import type { ChatMessageMetadata, TraceFeedback } from "@/lib/chat";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const { messages, setMessages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [feedback, setFeedback] = useState<Record<string, TraceFeedback>>({});

  // Hydrate from Mastra memory so the thread survives a page reload. History and
  // feedback are applied in the same tick, so a restored message never renders
  // before the vote that belongs to it is known.
  useEffect(() => {
    Promise.all([
      fetch("/api/chat").then((res) => res.json()),
      fetch("/api/feedback").then((res) => res.json()),
    ])
      .then(([history, recorded]) => {
        setFeedback(recorded ?? {});
        if (Array.isArray(history) && history.length > 0) {
          setMessages(history);
        }
      })
      .catch(() => {
        // Nothing stored yet.
      });
  }, [setMessages]);

  const handleSubmit = (message: PromptInputMessage) => {
    if (!message.text.trim()) return;
    sendMessage({ text: message.text });
  };

  return (
    <main className="mx-auto flex h-screen w-full max-w-3xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="font-semibold text-lg">Feedback Eval Loop</h1>
        <Link
          className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
          href="/feedback"
        >
          All feedback
        </Link>
      </header>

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
    </main>
  );
}
