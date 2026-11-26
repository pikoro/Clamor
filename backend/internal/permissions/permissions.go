package permissions

// Bitmask permissions modeled closely after Discord's 64-bit RBAC system.
const (
	CreateInstantInvite int64 = 1 << 0
	KickMembers         int64 = 1 << 1
	BanMembers          int64 = 1 << 2
	Administrator       int64 = 1 << 3
	ManageChannels      int64 = 1 << 4
	ManageGuild         int64 = 1 << 5
	AddReactions        int64 = 1 << 6
	ViewAuditLog        int64 = 1 << 7
	ViewChannel         int64 = 1 << 10
	SendMessages        int64 = 1 << 11
	ManageMessages      int64 = 1 << 13
	EmbedLinks          int64 = 1 << 14
	AttachFiles         int64 = 1 << 15
	ReadMessageHistory  int64 = 1 << 16
	MentionEveryone     int64 = 1 << 17
	Connect             int64 = 1 << 20
	Speak               int64 = 1 << 21
	MuteMembers         int64 = 1 << 22
	DeafenMembers       int64 = 1 << 23
	MoveMembers         int64 = 1 << 24
	ChangeNickname      int64 = 1 << 26
	ManageNicknames     int64 = 1 << 27
	ManageRoles         int64 = 1 << 28
	ManageWebhooks      int64 = 1 << 29
	Video               int64 = 1 << 30
	CreatePublicThreads int64 = 1 << 35
	SendMessagesInThreads int64 = 1 << 38
	ManageThreads       int64 = 1 << 34
)

// AllPermissions represents every permission bit enabled.
const AllPermissions int64 = CreateInstantInvite |
	KickMembers |
	BanMembers |
	Administrator |
	ManageChannels |
	ManageGuild |
	AddReactions |
	ViewAuditLog |
	ViewChannel |
	SendMessages |
	ManageMessages |
	EmbedLinks |
	AttachFiles |
	ReadMessageHistory |
	MentionEveryone |
	Connect |
	Speak |
	MuteMembers |
	DeafenMembers |
	MoveMembers |
	ChangeNickname |
	ManageNicknames |
	ManageRoles |
	ManageWebhooks |
	Video |
	CreatePublicThreads |
	SendMessagesInThreads |
	ManageThreads

// DefaultEveryonePermissions are granted to the @everyone role on new guilds.
const DefaultEveryonePermissions int64 = CreateInstantInvite |
	AddReactions |
	ViewChannel |
	SendMessages |
	EmbedLinks |
	AttachFiles |
	ReadMessageHistory |
	Connect |
	Speak |
	Video |
	ChangeNickname |
	CreatePublicThreads |
	SendMessagesInThreads

// Overwrite represents a channel-level permission override for a role or member.
type Overwrite struct {
	TargetID   int64
	TargetType int16 // 0 = role, 1 = member
	Allow      int64
	Deny       int64
}

// Has checks whether perms includes the required permission (or Administrator).
func Has(perms, required int64) bool {
	if perms&Administrator == Administrator {
		return true
	}
	return perms&required == required
}

// ComputeBase computes a member's guild-level base permissions.
func ComputeBase(isOwner bool, everyonePerms int64, rolePerms []int64) int64 {
	if isOwner {
		return AllPermissions
	}
	perms := everyonePerms
	for _, rp := range rolePerms {
		perms |= rp
	}
	if perms&Administrator == Administrator {
		return AllPermissions
	}
	return perms
}

// ComputeChannel computes effective channel permissions applying Discord's overwrite order:
// 1. @everyone channel overwrite
// 2. Combined role overwrites (deny then allow)
// 3. Member-specific overwrite (deny then allow)
func ComputeChannel(basePerms int64, guildID, userID int64, memberRoleIDs []int64, overwrites []Overwrite) int64 {
	if basePerms&Administrator == Administrator {
		return AllPermissions
	}

	perms := basePerms

	roleSet := make(map[int64]struct{}, len(memberRoleIDs))
	for _, rid := range memberRoleIDs {
		roleSet[rid] = struct{}{}
	}

	var roleAllow, roleDeny int64
	var memberOverwrite *Overwrite

	for i := range overwrites {
		ow := &overwrites[i]
		if ow.TargetType == 0 && ow.TargetID == guildID {
			perms &^= ow.Deny
			perms |= ow.Allow
		} else if ow.TargetType == 0 {
			if _, ok := roleSet[ow.TargetID]; ok {
				roleDeny |= ow.Deny
				roleAllow |= ow.Allow
			}
		} else if ow.TargetType == 1 && ow.TargetID == userID {
			memberOverwrite = ow
		}
	}

	perms &^= roleDeny
	perms |= roleAllow

	if memberOverwrite != nil {
		perms &^= memberOverwrite.Deny
		perms |= memberOverwrite.Allow
	}

	return perms
}
