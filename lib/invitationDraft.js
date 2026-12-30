export function invitationEmailDraft(link) {
  return {
    subject: 'Your interview invitation',
    body: `Hello,\n\nYou are invited to complete an interview. Use this single-use link when you are ready:\n\n${link}\n\nThank you.`,
  };
}
