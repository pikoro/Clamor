package permissions

import "testing"

func TestPermissionsComputeAndOverrides(t *testing.T) {
	guildID := int64(100)
	userID := int64(200)
	modRoleID := int64(300)

	// Base permissions for regular member
	base := ComputeBase(false, DefaultEveryonePermissions, nil)
	if !Has(base, SendMessages) {
		t.Fatal("expected everyone to have SendMessages")
	}
	if Has(base, ManageGuild) {
		t.Fatal("did not expect everyone to have ManageGuild")
	}

	// Channel overwrites: @everyone denied SendMessages, modRole allowed SendMessages, member denied SendMessages
	overwrites := []Overwrite{
		{TargetID: guildID, TargetType: 0, Deny: SendMessages},
		{TargetID: modRoleID, TargetType: 0, Allow: SendMessages},
	}

	regularEff := ComputeChannel(base, guildID, userID, nil, overwrites)
	if Has(regularEff, SendMessages) {
		t.Fatal("expected @everyone overwrite to deny SendMessages")
	}

	modEff := ComputeChannel(base, guildID, userID, []int64{modRoleID}, overwrites)
	if !Has(modEff, SendMessages) {
		t.Fatal("expected mod role overwrite to restore SendMessages")
	}

	// Member-specific deny overrides role allow
	overwrites = append(overwrites, Overwrite{TargetID: userID, TargetType: 1, Deny: SendMessages})
	mutedModEff := ComputeChannel(base, guildID, userID, []int64{modRoleID}, overwrites)
	if Has(mutedModEff, SendMessages) {
		t.Fatal("expected member overwrite to override role allow")
	}

	// Owner always has AllPermissions
	ownerBase := ComputeBase(true, 0, nil)
	ownerEff := ComputeChannel(ownerBase, guildID, userID, nil, overwrites)
	if !Has(ownerEff, Administrator) || !Has(ownerEff, SendMessages) {
		t.Fatal("expected owner to bypass all overwrites")
	}
}
