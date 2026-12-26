export async function createRegisteredCustomer(Customer, details, { session }) {
  // Explicit new profile: matching a walk-in email never links that record.
  const [customer] = await Customer.create(
    [
      {
        userId: details.userId,
        fullName: details.fullName,
        email: details.email,
        phone: details.phone,
      },
    ],
    { session },
  );
  return customer;
}
