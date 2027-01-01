import { forwardRef, useEffect, useState } from 'react';
import {
  Box, Button, Typography, Avatar, Skeleton, IconButton,
  TextField, Dialog, DialogTitle, DialogContent, DialogActions,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { Message } from '../../types/message';
import { useAuth } from '../../providers/AuthProvider';

interface MessageListProps {
  messages: Message[];
  isLoading: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onEdit?: (messageId: string, content: string) => Promise<unknown>;
  onDelete?: (messageId: string) => Promise<unknown>;
}

const MessageList = forwardRef<HTMLDivElement, MessageListProps>(
  ({ messages, isLoading, hasOlder, loadingOlder, onLoadOlder, onEdit, onDelete }, ref) => {
    const { username } = useAuth();
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
      if (editingId && !messages.some((m) => m.id === editingId)) {
        setEditingId(null);
        setDraft("");
      }
      if (deletingId && !messages.some((m) => m.id === deletingId)) {
        setDeletingId(null);
      }
    }, [messages, editingId, deletingId]);

    const startEdit = (message: Message) => {
      setEditingId(message.id);
      setDraft(message.content);
    };

    const cancelEdit = () => {
      setEditingId(null);
      setDraft("");
    };

    const submitEdit = async (messageId: string) => {
      const trimmed = draft.trim();
      if (!trimmed || !onEdit) return;
      setSaving(true);
      try {
        await onEdit(messageId, trimmed);
        cancelEdit();
      } catch {
        // MutationCache.onError already shows the toast; keep the editor open.
      } finally {
        setSaving(false);
      }
    };

    const confirmDelete = async () => {
      if (!deletingId || !onDelete) return;
      setDeleting(true);
      try {
        await onDelete(deletingId);
        setDeletingId(null);
      } catch {
        // MutationCache.onError already shows the toast; keep the dialog open.
      } finally {
        setDeleting(false);
      }
    };

    return (
      <Box sx={{
        flex: 1,
        minHeight: 0,        // critical — lets flex child scroll instead of overflow
        overflowY: "auto",
        overflowX: "hidden",
        display: "flex",
        flexDirection: "column",
        px: { xs: 1, sm: 2 },
        py: 1,
        gap: 0.5,
        // Custom scrollbar
        "&::-webkit-scrollbar": { width: 8 },
        "&::-webkit-scrollbar-track": { bgcolor: "transparent" },
        "&::-webkit-scrollbar-thumb": {
          bgcolor: "#1e1f22",
          borderRadius: 4,
        },
      }}>

        {hasOlder && (
          <Button size="small" onClick={onLoadOlder} disabled={loadingOlder} sx={{ alignSelf: "center", flexShrink: 0 }}>
            {loadingOlder ? "Loading..." : "Load older messages"}
          </Button>
        )}

        {isLoading ? (
          // Skeleton loading state
          <Box sx={{ p: 1, display: "flex", flexDirection: "column", gap: 2 }}>
            {[1, 2, 3].map((i) => (
              <Box key={i} sx={{ display: "flex", gap: 1.5, alignItems: "flex-start" }}>
                <Skeleton variant="circular" width={36} height={36} sx={{ flexShrink: 0 }} />
                <Box sx={{ flex: 1 }}>
                  <Skeleton variant="text" width="20%" sx={{ mb: 0.5 }} />
                  <Skeleton variant="text" width="60%" />
                </Box>
              </Box>
            ))}
          </Box>
        ) : messages.length === 0 ? (
          <Box sx={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <Typography sx={{ color: "#5c5f66", fontSize: 14 }}>
              No messages yet. Say hello!
            </Typography>
          </Box>
        ) : (
          messages.map((message) => {
            const isOwn = message.author.username === username;
            const canMutate = isOwn && !message.pending && !message.failed && Boolean(onEdit || onDelete);
            const isEditing = editingId === message.id;
            return (
              <Box
                key={message.id}
                sx={{
                  position: "relative",
                  display: "flex",
                  flexShrink: 0,
                  alignItems: "flex-start",
                  gap: { xs: 1, sm: 1.5 },
                  px: { xs: 0.5, sm: 1 },
                  py: 0.75,
                  borderRadius: 1,
                  transition: "background .1s",
                  "&:hover": { bgcolor: "#2e3035" },
                  "&:hover .msg-actions, &:focus-within .msg-actions": { opacity: 1 },
                }}
              >
                {canMutate && !isEditing && (
                  <Box
                    className="msg-actions"
                    sx={{
                      position: "absolute",
                      top: -8,
                      right: 8,
                      opacity: 0,
                      transition: "opacity .1s",
                      display: "flex",
                      bgcolor: "#2b2d31",
                      border: "1px solid #1e1f22",
                      borderRadius: 1,
                      p: 0.25,
                    }}
                  >
                    {onEdit && (
                      <IconButton
                        size="small"
                        aria-label="Edit message"
                        onClick={() => startEdit(message)}
                        sx={{ color: "#b5bac1", "&:hover": { color: "#f2f3f5" } }}
                      >
                        <EditIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    )}
                    {onDelete && (
                      <IconButton
                        size="small"
                        aria-label="Delete message"
                        onClick={() => setDeletingId(message.id)}
                        sx={{ color: "#b5bac1", "&:hover": { color: "#f23f43" } }}
                      >
                        <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    )}
                  </Box>
                )}
                {/* Avatar */}
                <Avatar
                  src={message.author?.avatarUrl || ""}
                  sx={{
                    width: { xs: 28, sm: 36 },
                    height: { xs: 28, sm: 36 },
                    flexShrink: 0,
                    bgcolor: isOwn ? "#5865f2" : "#ed4245",
                    fontSize: { xs: 11, sm: 14 },
                    cursor: "pointer",
                    mt: 0.25,
                  }}
                >
                  {message.author.username.charAt(0).toUpperCase() || "?"}
                </Avatar>

                {/* Content */}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  {/* Author + timestamp */}
                  <Box sx={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 1,
                    flexWrap: "wrap",
                  }}>
                    <Typography sx={{
                      fontSize: { xs: 13, sm: 14 },
                      fontWeight: 600,
                      color: isOwn ? "#c9cdfb" : "#f2f3f5",
                      lineHeight: 1.3,
                    }}>
                      {isOwn ? "You" : message.author.username}
                    </Typography>
                    <Typography sx={{
                      fontSize: { xs: 10, sm: 11 },
                      color: "#5c5f66",
                      lineHeight: 1.3,
                    }}>
                      {new Date(message.timestamp).toLocaleString()}
                    </Typography>
                  </Box>

                  {/* Message text */}
                  {isEditing ? (
                    <Box sx={{ mt: 0.5 }}>
                      <TextField
                        fullWidth
                        multiline
                        size="small"
                        autoFocus
                        value={draft}
                        disabled={saving}
                        inputProps={{ maxLength: 4000, "aria-label": "Edit message content" }}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEdit();
                          } else if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            void submitEdit(message.id);
                          }
                        }}
                        sx={{
                          bgcolor: "#383a40",
                          borderRadius: 1,
                          "& .MuiInputBase-input": { color: "#dbdee1", fontSize: 14 },
                          "& fieldset": { borderColor: "#1e1f22" },
                        }}
                      />
                      <Box sx={{ display: "flex", gap: 1, mt: 0.5, alignItems: "center" }}>
                        <Button size="small" variant="contained" disabled={saving || !draft.trim()} onClick={() => void submitEdit(message.id)} sx={{ bgcolor: "#5865f2", textTransform: "none", py: 0.25 }}>
                          Save
                        </Button>
                        <Button size="small" disabled={saving} onClick={cancelEdit} sx={{ color: "#b5bac1", textTransform: "none", py: 0.25 }}>
                          Cancel
                        </Button>
                      </Box>
                    </Box>
                  ) : (
                    <Typography sx={{
                      fontSize: { xs: 13, sm: 14 },
                      color: message.failed ? "#ed4245" : message.pending ? "#80848e" : "#dbdee1",
                      lineHeight: 1.5,
                      wordBreak: "break-word",   // wraps long URLs / words
                      whiteSpace: "pre-wrap",    // preserves newlines
                      mt: 0.25,
                    }}>
                      {message.content}
                      {message.edited && (
                        <Typography component="span" sx={{ fontSize: 10, color: "#80848e", ml: 0.75 }}>
                          (edited)
                        </Typography>
                      )}
                    </Typography>
                  )}
                  {message.failed && (
                    <Typography role="alert" sx={{ fontSize: 11, color: "#ed4245" }}>
                      Not delivered
                    </Typography>
                  )}
                </Box>
              </Box>
            );
          })
        )}

        {/* Scroll anchor */}
        <div ref={ref} />

        <Dialog
          open={Boolean(deletingId)}
          onClose={() => !deleting && setDeletingId(null)}
          PaperProps={{ sx: { bgcolor: "#313338", color: "#f2f3f5" } }}
        >
          <DialogTitle>Delete message?</DialogTitle>
          <DialogContent>
            <Typography sx={{ fontSize: 14, color: "#b5bac1" }}>
              This will remove the message for everyone in this channel.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeletingId(null)} disabled={deleting} sx={{ color: "#b5bac1" }}>
              Cancel
            </Button>
            <Button onClick={() => void confirmDelete()} disabled={deleting} variant="contained" color="error">
              Delete
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    );
  }
);

MessageList.displayName = "MessageList";
export default MessageList;