import { useEffect, useState } from "react";
import { useNavigate, useParams, Navigate } from "react-router-dom";
import { Alert, Box, Button, CircularProgress, Typography } from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../providers/AuthProvider";
import ServerService from "../../services/server.service";
import type { Server } from "../../types/server";

// Deduplicates in-flight joins per invite code so React StrictMode remounts reuse one POST.
const inFlightJoins = new Map<string, Promise<Server>>();

function joinOnce(code: string): Promise<Server> {
  const existing = inFlightJoins.get(code);
  if (existing) return existing;
  const promise = ServerService.joinServer(code).finally(() => {
    inFlightJoins.delete(code);
  });
  inFlightJoins.set(code, promise);
  return promise;
}

export default function InviteJoinPage() {
  const { code } = useParams();
  const { isLoggedIn, authInitialized } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"joining" | "error">("joining");
  const [errorMessage, setErrorMessage] = useState<string>("");

  useEffect(() => {
    if (!authInitialized || !isLoggedIn || !code) return;
    let active = true;
    setStatus("joining");
    setErrorMessage("");

    joinOnce(code)
      .then((server) => {
        if (!active) return;
        queryClient.setQueryData<Server[]>(["servers"], (old) => {
          if (!old) return [server];
          if (old.some((s) => s.id === server.id)) return old;
          return [...old, server];
        });
        navigate(`/channels/${server.id}`, { replace: true });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setStatus("error");
        setErrorMessage(
          err instanceof Error ? err.message : "This invite is invalid, expired, or has been used up.",
        );
      });

    return () => {
      active = false;
    };
  }, [authInitialized, isLoggedIn, code, navigate, queryClient]);

  if (!authInitialized) {
    return (
      <Box sx={containerSx}>
        <CircularProgress size={28} sx={{ color: "#5865f2" }} />
      </Box>
    );
  }

  if (!isLoggedIn) {
    const next = encodeURIComponent(`/invite/${code ?? ""}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return (
    <Box sx={containerSx}>
      <Box sx={{ width: "100%", maxWidth: 420, bgcolor: "#2b2d31", borderRadius: 2, p: 4, textAlign: "center" }}>
        {status === "joining" ? (
          <>
            <CircularProgress size={28} sx={{ color: "#5865f2", mb: 2 }} />
            <Typography sx={{ color: "#f2f3f5", fontSize: 16, fontWeight: 600 }}>
              Joining server...
            </Typography>
          </>
        ) : (
          <>
            <Typography sx={{ color: "#f2f3f5", fontSize: 18, fontWeight: 700, mb: 2 }}>
              Unable to join server
            </Typography>
            <Alert severity="error" sx={{ mb: 3, bgcolor: "#3c1f1f", color: "#f2f3f5", textAlign: "left" }}>
              {errorMessage}
            </Alert>
            <Button variant="contained" onClick={() => navigate("/channels/@me")} sx={{ bgcolor: "#5865f2" }}>
              Go to Home
            </Button>
          </>
        )}
      </Box>
    </Box>
  );
}

const containerSx = {
  minHeight: "100vh",
  width: "100vw",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  bgcolor: "#313338",
  px: 2,
};
