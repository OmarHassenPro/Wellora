// Billing uses integer millimes so the server and browser agree on each price.
export const billingCurrency = "TND";
export const spreadsheetExportMillimes = 990;
export const usernameChangeMillimes = 990;

// Keep integer millimes for calculations and convert only when displaying the price.
export function billingPrice(millimes) {
  // Show a third decimal only when rounding to two places would lose money.
  const digits = millimes % 1000 === 0 ? 0 : millimes % 10 === 0 ? 2 : 3;
  return (millimes / 1000).toFixed(digits) + " " + billingCurrency;
}

// The plan keys also identify billing periods in checkout requests.
export const proPlans = {
  monthly: {
    label: "Monthly",
    amountMillimes: 9990,
    interval: "per month",
    months: 1,
  },
  yearly: {
    label: "Yearly",
    amountMillimes: 99990,
    interval: "per year",
    months: 12,
  },
  lifetime: {
    label: "Lifetime",
    amountMillimes: 299000,
    interval: "one time",
    months: 0,
  },
};

export const yearlySavings =
  proPlans.monthly.amountMillimes * 12 - proPlans.yearly.amountMillimes;
