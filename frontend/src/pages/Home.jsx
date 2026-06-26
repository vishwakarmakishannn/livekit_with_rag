import { useNavigate } from 'react-router-dom';
import { LogOut, Plus, FileText, MessageSquare, Mic, User, Bot, Wrench, Settings, Upload, Trash2, Volume2, VolumeX, X, Brain, Link, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { LiveKitRoom, RoomAudioRenderer, useVoiceAssistant, useLocalParticipant, useTrackTranscription, useTrackVolume, useTracks, useRoomContext } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { API_BASE_URL, LIVEKIT_URL } from '../config';
import '@livekit/components-styles';

function VoiceVisualizer() {
  const { localParticipant } = useLocalParticipant();
  
  const micTracks = useTracks([Track.Source.Microphone]);
  const localMicRef = micTracks.find(t => t.participant.identity === localParticipant?.identity);
  const localVolume = useTrackVolume(localMicRef) || 0;

  const { audioTrack: agentAudioTrack } = useVoiceAssistant();
  const agentVolume = useTrackVolume(agentAudioTrack) || 0;

  const volume = Math.max(localVolume, agentVolume);

  return (
    <div className="custom-visualizer">
      {Array.from({ length: 24 }).map((_, i) => {
        const centerDist = Math.abs(i - 11.5) / 11.5;
        const multiplier = Math.max(0.15, 1 - centerDist);
        const activeHeight = volume > 0.01 ? (volume * 80 * multiplier) : 0;
        const height = 6 + activeHeight;
        return (
          <div key={i} className="lk-bar" style={{ height: `${height}px` }}></div>
        );
      })}
    </div>
  );
}

function VoiceControlsArea({ token, isConnecting, onConnect, onDisconnect }) {
  const { localParticipant } = useLocalParticipant();
  const isMicEnabled = localParticipant?.isMicrophoneEnabled ?? true;
  const isActive = !!token;
  const [isAudioMuted, setIsAudioMuted] = useState(false);

  const toggleMic = () => {
    if (localParticipant) {
      localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
    }
  };

  const toggleAudio = () => {
    setIsAudioMuted(!isAudioMuted);
  };

  return (
    <>
      <div className="voice-controls-area">
        <div className="voice-visualizer-container">
          {isActive ? (
            <VoiceVisualizer />
          ) : (
            <div className="custom-visualizer disconnected-visualizer">
              {Array.from({ length: 24 }).map((_, i) => (
                <div key={i} className="lk-bar"></div>
              ))}
            </div>
          )}
        </div>
        
        <div className="mic-button-container">
          <button
            className={`mic-button ${isActive ? 'active' : ''}`}
            disabled={isConnecting || (!isActive && !onConnect)}
            onClick={isActive ? undefined : onConnect}
          >
            <Mic size={24} className="mic-icon" strokeWidth={isActive ? 2 : 1.5} />
          </button>
          <div className="mic-label">{isActive ? 'Listening' : isConnecting ? 'Connecting...' : 'Click to start'}</div>
          
          <div className="call-controls">
            <button
              className={`control-btn ${!isMicEnabled ? 'muted' : ''}`}
              disabled={!isActive}
              onClick={toggleMic}
              title={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
            >
              <Mic size={18} strokeWidth={2} />
            </button>
            <button 
              className={`control-btn ${isAudioMuted ? 'muted' : ''}`} 
              disabled={!isActive} 
              onClick={toggleAudio}
              title={isAudioMuted ? 'Unmute speaker' : 'Mute speaker'}
            >
              {isAudioMuted ? <VolumeX size={18} strokeWidth={2} /> : <Volume2 size={18} strokeWidth={2} />}
            </button>
            <button
              className="control-btn"
              disabled={!isActive && !isConnecting}
              onClick={onDisconnect}
              style={{color: '#64748b'}}
              title="Disconnect"
            >
              <X size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
      </div>
      {!isAudioMuted && <RoomAudioRenderer />}
    </>
  );
}

function parseJsonMaybe(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function normalizeToolCallPayload(value) {
  const parsed = parseJsonMaybe(value);
  const payload = parsed && typeof parsed === 'object' && 'text' in parsed
    ? parseJsonMaybe(parsed.text)
    : parsed;
  const data = payload && typeof payload === 'object' ? payload : {};
  const response = data.response && typeof data.response === 'object' ? data.response : {};

  return {
    id: parsed?.id,
    data,
    name: data.function || data.function_name || response.function || response.function_name || 'unknown_tool',
  };
}

function MessageItem({ msg }) {
  if (msg.sender === 'tool_call') {
    try {
      const { data, name } = normalizeToolCallPayload(msg.text);
      return (
        <div className="message tool-message-wrapper">
          <div className="avatar tool-avatar">
            <Wrench size={14} />
          </div>
          <div className="message-content" style={{ flex: 1, minWidth: 0 }}>
            <div className="message-header">
              <span className="sender tool-sender-name">Tool Call</span>
              <span className="timestamp">{new Date(msg.timeMs).toLocaleTimeString()}</span>
            </div>
            <details className="tool-details-new">
              <summary><span className="chevron">&gt;</span> {name}</summary>
              <pre className="json-display">{JSON.stringify(data, null, 2)}</pre>
            </details>
          </div>
        </div>
      );
    } catch { return null; }
  } else if (msg.sender === 'tool_response') {
    return null;
  } else {
    return (
      <div className={`message ${msg.sender === 'user' ? 'user' : 'ai'}`}>
        <div className={`avatar ${msg.sender === 'user' ? 'user-avatar' : 'ai-avatar'}`}>
          {msg.sender === 'user' ? <User size={16} /> : 'A'}
        </div>
        <div className="message-content">
          <div className="message-header">
            <span className="sender">{msg.sender === 'user' ? 'You' : 'Aura AI'}</span>
            <span className="timestamp">{new Date(msg.timeMs).toLocaleTimeString()}</span>
          </div>
          <p style={{ opacity: msg.isLive && !msg.final ? 0.7 : 1, transition: 'opacity 0.2s' }}>
            {msg.text}
          </p>
        </div>
      </div>
    );
  }
}

function ConnectedMessages({ displayMessages, messagesEndRef, onUnmount }) {
  const { localParticipant } = useLocalParticipant();
  const microphoneTrack = localParticipant?.getTrackPublication(Track.Source.Microphone);
  
  const { segments: userSegments } = useTrackTranscription({
    publication: microphoneTrack,
    source: Track.Source.Microphone,
    participant: localParticipant
  });

  const room = useRoomContext();
  const [llmStreams, setLlmStreams] = useState({});

  useEffect(() => {
    if (!room) return;
    const handleData = (payload, participant, kind, topic) => {
      if (topic === "llm_stream") {
        try {
          const str = new TextDecoder().decode(payload);
          const data = JSON.parse(str);
          setLlmStreams(prev => ({
            ...prev,
            [data.id]: {
              id: data.id,
              text: data.text,
              sender: 'ai',
              isLive: !data.final,
              final: data.final,
              timeMs: prev[data.id]?.timeMs || Date.now()
            }
          }));
        } catch {}
      } else if (topic === "tool_call") {
        try {
          const str = new TextDecoder().decode(payload);
          const data = JSON.parse(str);
          const toolCall = normalizeToolCallPayload(data);
          setLlmStreams(prev => ({
            ...prev,
            [data.id]: {
              id: data.id,
              text: JSON.stringify(toolCall.data),
              sender: 'tool_call',
              isLive: false,
              final: true,
              timeMs: Date.now()
            }
          }));
        } catch {}
      }
    };
    room.on('dataReceived', handleData);
    return () => room.off('dataReceived', handleData);
  }, [room]);

  const messagesCount = displayMessages.length;
  useEffect(() => {
    setLlmStreams(prev => {
      const active = {};
      let changed = false;
      for (const id in prev) {
        if (!prev[id].final) active[id] = prev[id];
        else changed = true;
      }
      return changed ? active : prev;
    });
  }, [messagesCount]);

  const allLive = useMemo(() => [
    ...Object.values(llmStreams),
    ...userSegments.map(s => ({...s, sender: 'user', isLive: true}))
  ].filter(s => s.text && s.text.trim().length > 0), [llmStreams, userSegments]);

  const allCombined = useMemo(() => [
    ...displayMessages.map(m => ({...m, isLive: false, timeMs: new Date(m.created_at).getTime()})),
    ...allLive.map(s => ({...s, timeMs: s.timeMs || s.firstReceivedTime || s.startTime || Date.now()}))
  ].sort((a, b) => a.timeMs - b.timeMs), [allLive, displayMessages]);

  useEffect(() => {
    const container = document.getElementById('chat-messages-container');
    if (container) {
      const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 150;
      if (isNearBottom) {
        messagesEndRef?.current?.scrollIntoView({ behavior: 'smooth' });
      }
    } else {
      messagesEndRef?.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [allCombined, messagesEndRef]);

  const allCombinedRef = useRef(allCombined);
  useEffect(() => {
    allCombinedRef.current = allCombined.map(m => ({...m, isLive: false}));
  }, [allCombined]);

  useEffect(() => {
    return () => {
      if (onUnmount) onUnmount(allCombinedRef.current);
    };
  }, [onUnmount]);

  return (
    <>
      {allCombined.map(msg => (
        <MessageItem key={msg.id} msg={msg} />
      ))}
    </>
  );
}

function Home() {
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [optimisticMessages, setOptimisticMessages] = useState(null);
  const [token, setToken] = useState(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [initialMessageIds, setInitialMessageIds] = useState(new Set());
  const messagesEndRef = useRef(null);

  const [memories, setMemories] = useState([]);
  const [isMemoryPanelOpen, setIsMemoryPanelOpen] = useState(false);
  const [isMemoryLoading, setIsMemoryLoading] = useState(false);
  const [memoryError, setMemoryError] = useState('');
  
  const [sidebarTab, setSidebarTab] = useState('chats');
  const [ragFiles, setRagFiles] = useState([]);
  const [isFilesLoading, setIsFilesLoading] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [isAddingLink, setIsAddingLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [fileError, setFileError] = useState('');

  const fetchMemories = async () => {
    setIsMemoryLoading(true);
    setMemoryError('');
    try {
      const res = await fetch(`${API_BASE_URL}/memories`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (!res.ok) throw new Error('Could not load memories');
      setMemories(await res.json());
    } catch (err) {
      setMemoryError(err?.message || 'Could not load memories');
    } finally {
      setIsMemoryLoading(false);
    }
  };

  const toggleMemoryPanel = () => {
    const nextOpen = !isMemoryPanelOpen;
    setIsMemoryPanelOpen(nextOpen);
    if (nextOpen) fetchMemories();
  };

  const deleteMemory = async (id) => {
    try {
      const res = await fetch(`${API_BASE_URL}/memories/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (!res.ok) throw new Error('Could not delete memory');
      setMemories((items) => items.filter((memory) => memory.id !== id));
    } catch (err) {
      setMemoryError(err?.message || 'Could not delete memory');
    }
  };

  const deleteAllMemories = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/memories`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (!res.ok) throw new Error('Could not delete memories');
      setMemories([]);
    } catch (err) {
      setMemoryError(err?.message || 'Could not delete memories');
    }
  };

  const fetchFiles = async () => {
    setIsFilesLoading(true);
    setFileError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/files`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
      });
      if (!res.ok) throw new Error('Could not load files');
      setRagFiles(await res.json());
    } catch (err) {
      setFileError(err?.message || 'Could not load files');
    } finally {
      setIsFilesLoading(false);
    }
  };

  useEffect(() => {
    if (sidebarTab === 'files') {
      fetchFiles();
    }
  }, [sidebarTab]);

  useEffect(() => {
    if (sidebarTab !== 'files') return;
    if (!ragFiles.some((file) => file.status === 'processing')) return;
    const intervalId = window.setInterval(fetchFiles, 2500);
    return () => window.clearInterval(intervalId);
  }, [ragFiles, sidebarTab]);

  const uploadRagFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsUploadingFile(true);
    setFileError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`${API_BASE_URL}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        body: formData,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not upload PDF');
      }
      fetchFiles();
    } catch (err) {
      setFileError(err?.message || 'Could not upload PDF');
    } finally {
      setIsUploadingFile(false);
    }
  };

  const addLink = async (e) => {
    e.preventDefault();
    if (!linkUrl.trim()) return;

    setIsAddingLink(true);
    setFileError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/files/link`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url: linkUrl.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not add link');
      }
      setLinkUrl('');
      fetchFiles();
    } catch (err) {
      setFileError(err?.message || 'Could not add link');
    } finally {
      setIsAddingLink(false);
    }
  };

  const deleteFile = async (e, id) => {
    e.stopPropagation();
    try {
      const res = await fetch(`${API_BASE_URL}/api/files/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) throw new Error('Could not delete file');
      setRagFiles((files) => files.filter((f) => f.id !== id));
    } catch (err) {
      setFileError(err?.message || 'Could not delete file');
    }
  };

  const handleLogout = useCallback(() => {
    localStorage.removeItem('token');
    navigate('/login');
  }, [navigate]);

  const loadConversations = useCallback(async (authToken) => {
    try {
      const res = await fetch(`${API_BASE_URL}/conversations`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const fetchUser = async () => {
      const storedToken = localStorage.getItem('token');
      try {
        const response = await fetch(`${API_BASE_URL}/auth/users/me`, {
          headers: { 'Authorization': `Bearer ${storedToken}` }
        });
        if (response.ok) {
          loadConversations(storedToken);
        } else {
          handleLogout();
        }
      } catch {
        handleLogout();
      }
    };
    fetchUser();
  }, [handleLogout, loadConversations]);

  const fetchMessages = async (convId = activeConvId) => {
    if (!convId) return;
    const storedToken = localStorage.getItem('token');
    try {
      const res = await fetch(`${API_BASE_URL}/conversations/${convId}/messages`, {
        headers: { 'Authorization': `Bearer ${storedToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data);
        setOptimisticMessages(null);
      }
    } catch {}
  };

  useEffect(() => {
    fetchMessages(activeConvId);
  }, [activeConvId]);

  const createNewChat = async (autoConnect = false) => {
    const storedToken = localStorage.getItem('token');
    try {
      const res = await fetch(`${API_BASE_URL}/conversations`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${storedToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ title: 'New Conversation' })
      });
      if (res.ok) {
        const newConv = await res.json();
        setConversations([newConv, ...conversations]);
        setActiveConvId(newConv.id);
        setToken(null);
        setInitialMessageIds(new Set());
        if (autoConnect === true) {
          connectLiveKitForRoom(newConv.id);
        }
      }
    } catch {}
  };

  const deleteConversation = async (id, e) => {
    e.stopPropagation();
    const storedToken = localStorage.getItem('token');
    try {
      const res = await fetch(`${API_BASE_URL}/conversations/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${storedToken}` }
      });
      if (res.ok) {
        setConversations(conversations.filter(c => c.id !== id));
        if (activeConvId === id) {
          setActiveConvId(null);
          setToken(null);
          setMessages([]);
          setInitialMessageIds(new Set());
        }
      }
    } catch {}
  };

  const connectLiveKitForRoom = async (roomId) => {
    setIsConnecting(true);
    const storedToken = localStorage.getItem('token');
    try {
      const res = await fetch(`${API_BASE_URL}/livekit/token?room=${roomId}`, {
        headers: { 'Authorization': `Bearer ${storedToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setInitialMessageIds(new Set(messages.map(m => m.id)));
        setToken(data.token);
      }
    } catch {}
    setIsConnecting(false);
  };

  const connectLiveKit = () => {
    if (activeConvId) {
      connectLiveKitForRoom(activeConvId);
    }
  };
  
  const disconnectLiveKit = () => {
    setToken(null);
    setTimeout(() => {
      fetchMessages(activeConvId);
    }, 500);
  };

  const activeConversation = conversations.find(c => c.id === activeConvId);
  const displayMessages = token 
    ? messages.filter(m => initialMessageIds.has(m.id) || m.sender === 'tool_call') 
    : (optimisticMessages || messages).filter(m => m.sender !== 'tool_response');

  useEffect(() => {
    if (!token) {
      const container = document.getElementById('chat-messages-container');
      if (container) {
        const isNearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 150;
        if (isNearBottom) {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
      } else {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }, [displayMessages, token]);

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="logo-section">
            <div className="logo-icon">A</div>
            <span className="logo-text">Aura Voice</span>
          </div>
          <div className="header-actions">
            <button className={`icon-btn ${isMemoryPanelOpen ? 'active' : ''}`} onClick={toggleMemoryPanel} title="Saved Memories">
              <Brain size={16} strokeWidth={2.5} />
            </button>
            <button className="icon-btn" title="Settings"><Settings size={16}/></button>
            <button className="icon-btn" title="New Chat" onClick={createNewChat}><Plus size={16}/></button>
            <button className="icon-btn logout-btn" onClick={handleLogout} title="Logout">
              <LogOut size={16} />
            </button>
          </div>
        </div>

        {isMemoryPanelOpen ? (
          <div className="memory-panel">
            <div className="memory-popover-header">
              <div>
                <div className="memory-popover-title">Saved memories</div>
                <div className="memory-popover-subtitle">{memories.length} active</div>
              </div>
              <button
                className="memory-delete-all"
                onClick={deleteAllMemories}
                disabled={!memories.length || isMemoryLoading}
              >
                Delete all
              </button>
            </div>

            {memoryError ? <div className="memory-error">{memoryError}</div> : null}

            <div className="memory-list">
              {isMemoryLoading ? (
                <div className="memory-empty">Loading...</div>
              ) : memories.length ? (
                memories.map((memory) => (
                  <div className="memory-item" key={memory.id}>
                    <div className="memory-item-text">
                      <div className="memory-label">
                        {memory.key.replaceAll('_', ' ')}
                        <span>{memory.fact_type}</span>
                      </div>
                      <div className="memory-value">{memory.value}</div>
                    </div>
                    <button
                      className="memory-delete-btn"
                      onClick={() => deleteMemory(memory.id)}
                      title="Delete memory"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              ) : (
                <div className="memory-empty">No saved memories yet</div>
              )}
            </div>
          </div>
        ) : null}

        <div className="tabs">
          <button className={`tab ${sidebarTab === 'chats' ? 'active' : ''}`} onClick={() => setSidebarTab('chats')}>Chats</button>
          <button className={`tab ${sidebarTab === 'files' ? 'active' : ''}`} onClick={() => setSidebarTab('files')}>Files</button>
        </div>

        {sidebarTab === 'chats' ? (
          <div className="history-list">
            {conversations.length === 0 ? (
              <div className="empty-history">
                <p>No history</p>
              </div>
            ) : (
              conversations.map(conv => (
                <div 
                  key={conv.id} 
                  className={`history-item ${activeConvId === conv.id ? 'active' : ''}`}
                  onClick={() => { 
                    if (activeConvId === conv.id) {
                      fetchMessages(conv.id);
                    } else {
                      setActiveConvId(conv.id);
                    }
                    setToken(null); 
                  }}
                >
                  <MessageSquare size={16} className="item-icon" />
                  <div className="item-content" style={{ flex: 1 }}>
                    <span className="item-title">{conv.title}</span>
                    <span className="item-date">{new Date(conv.created_at).toLocaleDateString()}</span>
                  </div>
                  <button className="icon-btn delete-btn" onClick={(e) => deleteConversation(conv.id, e)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="files-panel">
            <form className="link-form" onSubmit={addLink}>
              <div className="link-input-wrap">
                <Link size={15} />
                <input
                  value={linkUrl}
                  onChange={(event) => setLinkUrl(event.target.value)}
                  placeholder="Paste a link"
                  disabled={isAddingLink}
                  inputMode="url"
                  required
                />
              </div>
              <button className="link-add-btn" type="submit" disabled={isAddingLink || !linkUrl.trim()}>
                {isAddingLink ? 'Adding...' : 'Add'}
              </button>
            </form>
            
            <label className={`file-upload ${isUploadingFile ? 'disabled' : ''}`}>
              <Upload size={16} />
              <span>{isUploadingFile ? 'Uploading...' : 'Upload PDF'}</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                disabled={isUploadingFile}
                onChange={uploadRagFile}
                style={{ display: 'none' }}
              />
            </label>
            <button className="file-refresh-btn" onClick={fetchFiles} disabled={isFilesLoading} title="Refresh files">
              <RefreshCw size={15} className={isFilesLoading ? 'spinning' : ''} />
            </button>
            
            {fileError && <div className="file-error">{fileError}</div>}
            
            <div className="file-list">
              {isFilesLoading ? (
                <div className="file-empty">Loading files...</div>
              ) : ragFiles.length === 0 ? (
                <div className="file-empty">No files uploaded yet</div>
              ) : (
                ragFiles.map((file) => (
                  <div key={file.id} className="file-item">
                    {file.source_type === 'link' ? (
                      <Link size={17} className="file-icon" />
                    ) : (
                      <FileText size={17} className="file-icon" />
                    )}
                    <div className="file-details">
                      <div className="file-name" title={file.title || file.filename}>{file.title || file.filename}</div>
                      <div className="file-meta">
                        {file.status === 'ready' && <>{file.chunk_count} chunks</>}
                      </div>
                      {file.error ? <div className="file-error-text">{file.error}</div> : null}
                    </div>
                    <div className="file-actions">
                      <span className="source-type">{file.source_type === 'link' ? 'Link' : 'PDF'}</span>
                      <span className={`file-status ${file.status}`}>{file.status}</span>
                      <button className="delete-btn file-delete" onClick={(e) => deleteFile(e, file.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </aside>

      {/* Main Chat Area */}
      <main className="main-chat">
        <LiveKitRoom
          token={token}
          serverUrl={LIVEKIT_URL}
          connect={!!token}
          onDisconnected={disconnectLiveKit}
          style={{ display: 'flex', flexDirection: 'column', flex: 1, width: '100%', minHeight: 0 }}
        >
          {activeConversation ? (
            <>
              <header className="chat-header">
                <h2>{activeConversation.title}</h2>
                <div className={`status-badge ${token ? 'connected' : 'disconnected'}`}>
                  <span className="dot" style={{ backgroundColor: token ? '#22c55e' : '#9ca3af' }}></span> 
                  {token ? 'Connected' : 'Disconnected'}
                </div>
              </header>

              <div id="chat-messages-container" className={`chat-messages ${(displayMessages.length === 0 && !token) ? 'empty-chat' : ''}`}>
                {(displayMessages.length === 0 && !token) ? (
                  <div className="empty-state">
                    <Bot size={48} className="empty-icon" />
                    <h3>Welcome to Aura Voice</h3>
                    <p>Start chatting by clicking the microphone below.</p>
                  </div>
                ) : (
                  <>
                    {!token ? displayMessages.map(msg => (
                      <MessageItem key={msg.id} msg={msg.timeMs ? msg : {...msg, timeMs: new Date(msg.created_at).getTime()}} />
                    )) : (
                      <ConnectedMessages displayMessages={displayMessages} messagesEndRef={messagesEndRef} onUnmount={setOptimisticMessages} />
                    )}
                    <div ref={messagesEndRef} />
                  </>
                )}
              </div>

              <VoiceControlsArea 
                token={token}
                isConnecting={isConnecting}
                onConnect={connectLiveKit}
                onDisconnect={disconnectLiveKit}
              />
            </>
          ) : (
            <>
              <header className="chat-header">
                <h2>Aura Voice</h2>
                <div className="status-badge disconnected">
                  <span className="dot"></span> Disconnected
                </div>
              </header>
              <div id="chat-messages-container" className="chat-messages empty-chat">
                <div className="empty-state">
                  <Bot size={48} className="empty-icon" />
                  <h3>Welcome to Aura Voice</h3>
                  <p>Start a new conversation or select one from the sidebar.</p>
                </div>
              </div>
              <VoiceControlsArea 
                token={token}
                isConnecting={isConnecting}
                onConnect={() => createNewChat(true)}
                onDisconnect={disconnectLiveKit}
              />
            </>
          )}
        </LiveKitRoom>
      </main>
    </div>
  );
}

export default Home;
