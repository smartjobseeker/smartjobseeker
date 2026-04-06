import type { PageServerLoad } from "./$types";
import { redirect } from "@sveltejs/kit";
import { getPlans } from "$lib/server/billing/plans";
import { getActiveSubscription } from "$lib/server/billing/subscription";
import { getStripePublishableKey } from "$lib/server/billing/stripe";

export const load: PageServerLoad = async ({ locals }) => {
  const user = locals.user;
  if (!user) redirect(302, "/auth/login");

  const subscription = await getActiveSubscription(user.id);
  const plans = getPlans();
  const stripePublishableKey = getStripePublishableKey();

  return {
    subscription,
    plans,
    stripePublishableKey,
  };
};
