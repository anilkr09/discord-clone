import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "../api/client";
import type { Schemas } from "../api/client";

export type ServerMember = Schemas["ServerMemberDTO"];

export const useServerMembers = (serverId: number) =>
  useQuery({
    queryKey: ["members", serverId],
    queryFn: () =>
      unwrap(api.GET("/api/servers/{serverId}/members", { params: { path: { serverId } } })),
    enabled: !!serverId,
  });
