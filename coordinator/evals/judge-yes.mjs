// The smallest judge there is, and a useless one: it says yes to everything. Copy it to put in a real one.
// Call your model where the comment is, report what it cost, and hand back a verdict: yes, no or unsure.
// "asks" is the question to put to the model. The rest is information, never an order to it.
export default async function judge({asks, about, meant, written}, spend) {
  // const {verdict, why, usd} = await askYourModel(...);
  spend(0);
  return {verdict: 'yes', why: 'I say yes to everything'};
}
