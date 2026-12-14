using RideSharing.Application.Interfaces;
using RideSharing.Domain.Enums;

namespace RideSharing.Infrastructure.Payment;

/// <summary>
/// Mock wallet: debit passenger, credit driver (never the same user).
/// </summary>
public class MockWalletPaymentProvider : IPaymentProvider
{
  private readonly IWalletService _wallets;

  public MockWalletPaymentProvider(IWalletService wallets) => _wallets = wallets;

  public PaymentMethodType Method => PaymentMethodType.MockWallet;

  public async Task<(bool Success, string? Reference, string? Error)> ProcessAsync(
      Guid paymentId,
      Guid payerUserId,
      Guid? payeeUserId,
      decimal amount,
      CancellationToken ct = default)
  {
    if (amount <= 0)
      return (false, null, "Payment amount must be greater than zero.");

    // 1) Always debit the passenger (payer)
    var (ok, err) = await _wallets.DebitForPaymentAsync(
        payerUserId, amount, paymentId, Guid.Empty, ct);

    if (!ok)
      return (false, null, err ?? "Wallet debit failed");

    // 2) Credit driver only if different user (avoids debit+credit same wallet = balance unchanged)
    if (payeeUserId.HasValue && payeeUserId.Value != payerUserId)
    {
      await _wallets.CreditRefundAsync(
          payeeUserId.Value, amount, paymentId, Guid.Empty, ct);
    }

    var reference = $"WALLET-{paymentId:N}"[..24];
    return (true, reference, null);
  }
}
