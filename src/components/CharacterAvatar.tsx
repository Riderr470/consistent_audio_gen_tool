import { useState } from "react";
import type { CharacterProfile } from "../types/studio";

interface CharacterAvatarProps {
  character: Pick<
    CharacterProfile,
    "name" | "avatarUrl" | "avatarZoom" | "colorHex"
  >;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps["size"]>, string> =
  {
    xs: "w-6 h-6 text-[10px]",
    sm: "w-8 h-8 text-xs",
    md: "w-11 h-11 text-sm",
    lg: "w-16 h-16 text-lg",
  };

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function CharacterAvatar({
  character,
  size = "md",
  className = "",
}: CharacterAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(character.avatarUrl && !imgFailed);

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#1B1F27] flex items-center justify-center font-display font-semibold select-none ${SIZE_CLASSES[size]} ${className}`}
      style={
        !showImage
          ? {
              background: `linear-gradient(135deg, ${character.colorHex}2A 0%, #171A21 100%)`,
              color: character.colorHex,
            }
          : undefined
      }
    >
      {showImage ? (
        <img
          src={character.avatarUrl}
          alt={character.name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover ${
            character.avatarZoom ? "object-top scale-[1.42]" : "object-center"
          }`}
        />
      ) : (
        <span>{getInitials(character.name)}</span>
      )}
    </div>
  );
}
