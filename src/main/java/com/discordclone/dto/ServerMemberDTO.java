package com.discordclone.dto;

import com.discordclone.model.Member;
import com.discordclone.model.Role;

import java.time.Instant;

/**
 * Member summary returned to other members of the same server. Deliberately omits email and
 * credentials.
 */
public record ServerMemberDTO(
        Long userId,
        String username,
        String nickname,
        Role role,
        Instant joinedAt,
        String avatarUrl
) {
    public static ServerMemberDTO fromEntity(Member member) {
        return new ServerMemberDTO(
                member.getId().getUserId(),
                member.getUser().getUsername(),
                member.getNickname(),
                member.getRole(),
                member.getJoinedAt(),
                ""
        );
    }
}
