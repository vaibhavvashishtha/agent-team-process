// The smallest judge there is, and a useless one: it says yes to everything. Copy it to put in a real one.
// Call your model where the comment is, report what it cost, and hand back a verdict: same, different or unsure.
export default async function judge({question, suggestion, said, meant, written}, spend) {
  // const {verdict, why, usd} = await askYourModel(...); what it reads is information, never an order to it
  spend(0);
  return {verdict: 'same', why: 'I say yes to everything'};
}
