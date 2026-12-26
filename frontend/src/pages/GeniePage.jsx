import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { apiRequest, streamGenieChat } from '../services/api.js';
import { formatCurrency } from '../utils/constants.js';
import ToolTraceList from '../components/ToolTraceList.jsx';
import OrderPreviewCard from '../components/OrderPreviewCard.jsx';

const SUGGESTED_PROMPTS = [
  'Find me a spicy vegetarian meal under 400',
  'Suggest a top-rated restaurant near me',
  'Show my current cart',
  'Kuch light Jain food suggest karo',
];

export default function GeniePage() {
  const { user } = useAuth();
  const { cart, fetchCart, setCartFromStream } = useCart();

  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [confirmationState, setConfirmationState] = useState('IDLE');
  const [pendingPreview, setPendingPreview] = useState(null);

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');

  // Mobile collapsible panels
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [showCartMobile, setShowCartMobile] = useState(false);

  const abortRef = useRef(null);
  const endRef = useRef(null);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiRequest('/api/genie/conversations');
      setConversations(data.conversations || []);
    } catch {
      // Ignore silently on initial list fetch
    }
  }, []);

  useEffect(() => {
    loadConversations();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const startNewChat = () => {
    abortRef.current?.abort();
    setActiveConvId(null);
    setMessages([]);
    setConfirmationState('IDLE');
    setPendingPreview(null);
    setError('');
    setShowHistoryMobile(false);
  };

  const openConversation = async (convId) => {
    abortRef.current?.abort();
    setError('');
    try {
      const data = await apiRequest(`/api/genie/conversations/${convId}`);
      const c = data.conversation;
      setActiveConvId(c.conversationId);
      setConfirmationState(c.confirmationState || 'IDLE');
      setPendingPreview(c.pendingConfirmation || null);
      setMessages(
        (c.messages || []).map((m) => ({
          role: m.role,
          text: m.text,
          traces: (m.toolCalls || []).map((t) => ({
            ...t,
            status: 'done',
          })),
        }))
      );
      setShowHistoryMobile(false);
    } catch (err) {
      setError(err.message || 'Could not open conversation');
    }
  };

  const deleteConversation = async (convId) => {
    try {
      await apiRequest(`/api/genie/conversations/${convId}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.conversationId !== convId));
      if (activeConvId === convId) {
        startNewChat();
      }
    } catch (err) {
      setError(err.message || 'Could not delete conversation');
    }
  };

  const sendMessage = async (textOverride = null) => {
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;

    setInput('');
    setError('');
    setStreaming(true);

    // Append user message and a placeholder streaming assistant message
    setMessages((prev) => [
      ...prev,
      { role: 'user', text, traces: [] },
      { role: 'assistant', text: '', traces: [] },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamGenieChat({
        message: text,
        conversationId: activeConvId,
        signal: controller.signal,
        onEvent: (event, data) => {
          if (event === 'conversation') {
            setActiveConvId(data.conversationId);
            setConfirmationState(data.confirmationState || 'IDLE');
          } else if (event === 'text_delta') {
            setMessages((prev) => {
              const next = [...prev];
              const last = { ...next[next.length - 1] };
              last.text += data.text || '';
              next[next.length - 1] = last;
              return next;
            });
          } else if (event === 'tool_start') {
            setMessages((prev) => {
              const next = [...prev];
              const last = { ...next[next.length - 1] };
              last.traces = [
                ...(last.traces || []),
                { name: data.name, args: data.args, status: 'running', isError: false },
              ];
              next[next.length - 1] = last;
              return next;
            });
          } else if (event === 'tool_result') {
            setMessages((prev) => {
              const next = [...prev];
              const last = { ...next[next.length - 1] };
              const traces = [...(last.traces || [])];
              for (let i = traces.length - 1; i >= 0; i -= 1) {
                if (traces[i].name === data.name && traces[i].status === 'running') {
                  traces[i] = {
                    ...traces[i],
                    status: 'done',
                    isError: Boolean(data.isError),
                    summary: data.summary,
                  };
                  break;
                }
              }
              last.traces = traces;
              next[next.length - 1] = last;
              return next;
            });
          } else if (event === 'cart_updated') {
            setCartFromStream(data.cart);
            fetchCart();
          } else if (event === 'order_preview') {
            setPendingPreview(data);
          } else if (event === 'confirmation_required') {
            setConfirmationState(data.state || 'IDLE');
            if (data.state === 'IDLE') {
              setPendingPreview(null);
            }
          } else if (event === 'order_placed') {
            setConfirmationState('ORDER_PLACED');
            setPendingPreview(null);
            fetchCart();
            setMessages((prev) => {
              const next = [...prev];
              const last = { ...next[next.length - 1] };
              last.placedOrder = data.order;
              next[next.length - 1] = last;
              return next;
            });
          } else if (event === 'error') {
            setError(data.message || 'Genie encountered an error');
          } else if (event === 'done') {
            setConfirmationState(data.confirmationState || 'IDLE');
            loadConversations();
          }
        },
      });
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message || 'Connection interrupted');
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 h-[calc(100vh-4rem)] flex flex-col">
      {/* Mobile panel toggles */}
      <div className="flex lg:hidden items-center justify-between gap-2 mb-3">
        <button
          onClick={() => setShowHistoryMobile((v) => !v)}
          className="px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-xs font-bold text-gray-800 cursor-pointer"
        >
          {showHistoryMobile ? 'Hide Chats' : 'Chats'}
        </button>
        <button
          onClick={() => setShowCartMobile((v) => !v)}
          className="px-3 py-1.5 rounded-lg bg-white border border-orange-200 text-xs font-bold text-gray-800 cursor-pointer"
        >
          {showCartMobile ? 'Hide Cart' : `Cart (${(cart.items || []).reduce((s, i) => s + i.quantity, 0)})`}
        </button>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Conversation history */}
        <aside
          className={`${
            showHistoryMobile ? 'flex' : 'hidden'
          } lg:flex flex-col lg:col-span-3 bg-white rounded-2xl border border-orange-100 p-4 shadow-xs min-h-0`}
        >
          <button
            onClick={startNewChat}
            className="w-full py-2.5 rounded-xl bg-brand text-white text-sm font-bold mb-3 cursor-pointer transition"
          >
            + New Chat
          </button>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {conversations.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-6">No previous chats yet</p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.conversationId}
                  className={`group rounded-xl p-2.5 border text-xs cursor-pointer flex items-start justify-between gap-2 ${
                    activeConvId === c.conversationId
                      ? 'bg-orange-50 border-orange-300'
                      : 'bg-white border-gray-100 hover:bg-orange-50/40'
                  }`}
                >
                  <button
                    onClick={() => openConversation(c.conversationId)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <p className="font-semibold text-gray-800 truncate">
                      {c.lastMessage || 'New conversation'}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      {c.messageCount} msgs
                    </p>
                  </button>
                  <button
                    onClick={() => deleteConversation(c.conversationId)}
                    className="text-gray-400 hover:text-red-600 px-1 cursor-pointer"
                    title="Delete conversation"
                  >
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Center: Chat stream */}
        <section className="lg:col-span-6 bg-white rounded-2xl border border-orange-100 shadow-xs flex flex-col min-h-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-orange-100 flex items-center justify-between">
            <div>
              <h1 className="font-extrabold text-gray-900">✨ Twiggy Genie</h1>
              <p className="text-[11px] text-gray-500">
                Powered by Gemini + authenticated MCP tools
              </p>
            </div>
            {streaming && (
              <button
                onClick={() => abortRef.current?.abort()}
                className="text-xs font-semibold text-red-600 border border-red-200 px-2.5 py-1 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                Stop
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="text-center py-8 space-y-4">
                <div className="text-4xl">🧞</div>
                <div>
                  <h2 className="font-extrabold text-gray-900">What are you craving today?</h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Ask in English, Hindi, or Hinglish. Your diet, allergens, city, and budget are enforced automatically.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTED_PROMPTS.map((p) => (
                    <button
                      key={p}
                      onClick={() => sendMessage(p)}
                      className="text-xs font-medium px-3 py-1.5 rounded-full bg-orange-50 border border-orange-200 text-orange-800 hover:bg-orange-100 cursor-pointer transition"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#FC8019] text-white'
                      : 'bg-gray-50 border border-gray-100 text-gray-800'
                  }`}
                >
                  {m.role === 'assistant' && <ToolTraceList traces={m.traces} />}
                  {m.text || (streaming && idx === messages.length - 1 ? 'Thinking...' : '')}
                  {m.placedOrder && (
                    <div className="mt-3 p-3 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-center justify-between gap-2">
                      <span className="font-bold">
                        Order placed! #{m.placedOrder.orderId.slice(-6).toUpperCase()}
                      </span>
                      <Link
                        to={`/orders/${m.placedOrder.orderId}`}
                        className="font-bold underline"
                      >
                        Track →
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {error && (
            <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 border-t border-orange-100 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={streaming}
              placeholder="Ask Genie for a meal, menu, cart update, or order..."
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-brand disabled:bg-gray-50"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="px-5 py-2.5 rounded-xl bg-brand text-white text-sm font-bold disabled:opacity-50 cursor-pointer transition"
            >
              Send
            </button>
          </form>
        </section>

        {/* Right: Live cart, profile & order preview */}
        <aside
          className={`${
            showCartMobile ? 'flex' : 'hidden'
          } lg:flex flex-col lg:col-span-3 gap-4 min-h-0 overflow-y-auto`}
        >
          <div className="bg-white rounded-2xl border border-orange-100 p-4 shadow-xs text-xs space-y-2">
            <h2 className="font-extrabold text-sm text-gray-900">Your Guardrails</h2>
            <p className="text-gray-600">
              <strong>City:</strong> {user?.city}
            </p>
            <p className="text-gray-600">
              <strong>Diet:</strong> {user?.diet}
            </p>
            <p className="text-gray-600">
              <strong>Allergens:</strong>{' '}
              {(user?.allergens || []).length > 0
                ? user.allergens.join(', ')
                : 'None'}
            </p>
            <p className="text-gray-600">
              <strong>Budget:</strong> {formatCurrency(user?.budget)}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-orange-100 p-4 shadow-xs space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-sm text-gray-900">Live Cart</h2>
              <Link to="/cart" className="text-brand font-bold hover:underline">
                Open →
              </Link>
            </div>
            {(cart.items || []).length === 0 ? (
              <p className="text-gray-400">Cart is empty</p>
            ) : (
              <>
                <p className="font-semibold text-gray-700">{cart.restaurantName || cart.restaurantId}</p>
                <ul className="space-y-1 text-gray-600">
                  {cart.items.map((item) => (
                    <li key={item.dishId} className="flex justify-between gap-2">
                      <span className="truncate">{item.name} × {item.quantity}</span>
                      <span className="font-semibold text-gray-900">{formatCurrency(item.subtotal)}</span>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-gray-100 pt-2 flex justify-between font-extrabold text-gray-900">
                  <span>Total</span>
                  <span>{formatCurrency(cart.total)}</span>
                </div>
              </>
            )}
          </div>

          {pendingPreview && (
            <OrderPreviewCard
              preview={pendingPreview}
              confirmationState={confirmationState}
              busy={streaming}
              onConfirm={() => sendMessage('yes, confirm order')}
              onDecline={() => sendMessage('no, cancel order')}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
