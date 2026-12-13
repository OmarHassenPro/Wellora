// Billing uses integer millimes so the server and browser agree on each price.
export const billingCurrency = "TND";
export const spreadsheetExportMillimes = 990;
export const usernameChangeMillimes = 990;

export function billingPrice(millimes) {
  const digits = millimes % 1000 === 0 ? 0 : millimes % 10 === 0 ? 2 : 3;
  return (millimes / 1000).toFixed(digits) + " " + billingCurrency;
}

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
