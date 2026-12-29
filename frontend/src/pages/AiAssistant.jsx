import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarClock, History, MessageSquare, Plus, ShieldCheck, Sparkles, Volume2,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  AI_MODE_META, AiChatPanel, AiConversationHistory,
} from '../components/AiChat';
import { Button, Segmented } from '../components/ui';

const HERO_COPY = {
  chat: {
    title: 'AI Health Assistant',
    subtitle: 'Ask health questions, understand medical terms, find real doctors and hospitals near you, check your appointments, and get step-by-step booking help — in English or Hindi, by typing or speaking.',
  },
  appointment: {
    title: 'AI Appointment Assistant',
    subtitle: 'Tell me what you need in plain language. I search real doctors, real open slots and real consultation fees, and I only book, reschedule or cancel after you explicitly confirm.',
  },
};

export default function AiAssistant({ mode = 'chat' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const meta = AI_MODE_META[mode] || AI_MODE_META.chat;
  const copy = HERO_COPY[mode] || HERO_COPY.chat;

  const [searchParams] = useSearchParams();
  const fromWidget = mode === 'chat' ? searchParams.get('c') : null;
  const initialConversation = fromWidget && /^[a-f\d]{24}$/i.test(fromWidget) ? fromWidget : null;
  const [conversationId, setConversationId] = useState(initialConversation);
  const [reloadKey, setReloadKey] = useState(0);
  const [deletingId, setDeletingId] = useState(null);
  const [activeMode, setActiveMode] = useState(mode);

  // The same component serves both assistants; reset the thread if the route mode changes.
  if (activeMode !== mode) {
    setActiveMode(mode);
    setConversationId(initialConversation);
    setReloadKey((value) => value + 1);
    setDeletingId(null);
  }

  // Opening the full page from the floating widget can carry its conversation in ?c=
  useEffect(() => {
    if (!fromWidget) return;
    const next = /^[a-f\d]{24}$/i.test(fromWidget) ? fromWidget : null;
    setConversationId((current) => (current === next ? current : next));
    setReloadKey((value) => value + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromWidget, mode]);

  const configRes = useResource('/ai/config');
  const historyRes = useResource(`/ai/conversations?scope=${mode}&limit=30`);
  const items = historyRes.data?.items || [];

  const startNew = useCallback(() => {
    setConversationId(null);
    setReloadKey((value) => value + 1);
  }, []);

  const openConversation = useCallback((item) => {
    if (!item?.id) return;
    setConversationId(item.id);
    setReloadKey((value) => value + 1);
  }, []);

  const deleteConversation = useCallback(async (item) => {
    if (!item?.id) return;
    setDeletingId(item.id);
    try {
      await api(`/ai/conversations/${item.id}`, { method: 'DELETE' });
      if (conversationId === item.id) {
        setConversationId(null);
        setReloadKey((value) => value + 1);
      }
      historyRes.reload();
      toast.success('Conversation deleted', 'The chat was removed from your history.');
    } catch (error) {
      toast.error('Could not delete conversation', error.message);
    } finally {
      setDeletingId(null);
    }
  }, [conversationId, historyRes, toast]);

  const otherMode = mode === 'chat' ? 'appointment' : 'chat';
  const firstName = (user?.name || '').split(' ')[0];

  return (
    <div className="ai-page stack-lg">
      <section className="hero ai-hero">
        <div className="hero-copy">
          <span className="hero-eyebrow">
            <Sparkles size={14} aria-hidden="true" /> SmartClinic AI · English &amp; हिन्दी · Voice enabled
          </span>
          <h1>{copy.title}</h1>
          <p>{copy.subtitle}</p>
          <div className="hero-actions">
            <Button variant="light" icon={Plus} onClick={startNew}>New conversation</Button>
            <Button
              variant="ghost-light"
              icon={otherMode === 'appointment' ? CalendarClock : MessageSquare}
              onClick={() => navigate(AI_MODE_META[otherMode].path)}
            >
              {otherMode === 'appointment' ? 'Open Appointment Assistant' : 'Open Health Assistant'}
            </Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><Sparkles size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><Volume2 size={17} /></span>
            <div>
              <small>Voice + text</small>
              <strong>Speak or type in EN / हिं</strong>
            </div>
          </div>
        </div>
      </section>

      <div className="ai-page-toolbar">
        <Segmented
          ariaLabel="Choose an AI assistant"
          value={mode}
          onChange={(next) => navigate(AI_MODE_META[next].path)}
          options={[
            { value: 'chat', label: 'Health assistant', icon: MessageSquare },
            { value: 'appointment', label: 'Appointment assistant', icon: CalendarClock },
          ]}
        />
        <span className="ai-toolbar-note">
          <ShieldCheck size={14} aria-hidden="true" />
          {firstName ? `Hi ${firstName} — y` : 'Y'}our conversations are private to your account and can be deleted any time.
        </span>
      </div>

      <div className="ai-layout">
        <aside className="card card-pad ai-history" aria-label="Conversation history">
          <div className="ai-history-head">
            <div className="card-head-title">
              <span className="card-head-icon"><History size={17} aria-hidden="true" /></span>
              <div>
                <h3>Recent chats</h3>
                <p className="card-sub">{meta.shortTitle} history</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" icon={Plus} onClick={startNew}>New</Button>
          </div>
          {historyRes.error && !historyRes.data && (
            <p className="ai-history-error" role="alert">
              {historyRes.error}{' '}
              <button type="button" className="text-btn" onClick={historyRes.reload}>Try again</button>
            </p>
          )}
          <AiConversationHistory
            items={items}
            loading={historyRes.loading}
            activeId={conversationId}
            onSelect={openConversation}
            onDelete={deleteConversation}
            deletingId={deletingId}
            emptyTitle="No conversations yet"
            emptyText="Ask your first question and it will be saved here for you."
          />
        </aside>

        <section className="card ai-chat-card" aria-label={meta.title}>
          <AiChatPanel
            key={mode}
            mode={mode}
            conversationId={conversationId}
            reloadKey={reloadKey}
            config={configRes.data}
            onConversationId={setConversationId}
            onHistoryChanged={historyRes.reload}
          />
        </section>
      </div>
    </div>
  );
}
