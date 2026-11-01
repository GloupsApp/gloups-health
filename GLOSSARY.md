# Identity and access

Gloups distinguishes the identity used to sign in from the account that owns a person's Gloups data.

## Language

**Authentication identity**:
A person's identity for signing in, including their name, email and email verification status. Several sign-in methods can belong to the same identity.
_Avoid_: Gloups account, sign-in method

**Gloups account**:
The stable ownership identity for a person's Gloups data. It is bound to one authentication identity and remains the same when that person's sign-in methods change.
_Avoid_: Authentication identity, provider account

**Sign-in method**:
A password credential or a linked Apple or Google identity through which a person can authenticate. A linked method can remain associated with an identity after losing provider access.
_Avoid_: Account, user

**Available sign-in method**:
A sign-in method that can still provide access: a password credential with a password, or a supported provider identity whose access is current and enabled.
_Avoid_: Linked method when availability matters

**Provider revocation**:
A provider's recorded withdrawal of access to a linked identity. Access requires a newer provider authorization; a disabled identity also requires the provider to enable it again.
_Avoid_: Unlinking, Gloups account deletion

**Unlinking**:
The deliberate removal of one sign-in method from an authentication identity while another available method remains.
_Avoid_: Sign-out, account deletion, provider revocation
