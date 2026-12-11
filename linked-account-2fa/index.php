<?php

use RainLoop\Exceptions\ClientException;
use RainLoop\Model\Account;
use RainLoop\Model\AdditionalAccount;
use RainLoop\Notifications;
use RainLoop\Providers\Storage\Enumerations\StorageType;

/**
 * A linked ("additional") account asks for its own two-step verification code once per browser.
 *
 * Enforcement sits on the IMAP, SMTP and Sieve logins of the linked account, not on UI actions:
 * every path that reaches its mail (add, switch, unread counter, import, read, send) has to log
 * in there. The check runs after the password was accepted, so it cannot be used to test codes
 * of an account whose password is unknown.
 */
class LinkedAccount2faPlugin extends \RainLoop\Plugins\AbstractPlugin
{
	const
		NAME     = 'Linked Account 2FA',
		VERSION  = '1.0.0',
		RELEASE  = '2026-12-10',
		REQUIRED = '2.36.0',
		CATEGORY = 'Login',
		LICENSE  = 'MIT',
		DESCRIPTION = 'Linked accounts require their own TOTP code, remembered per browser';

	const MARKER = 'linked-2fa';

	public function Init(): void
	{
		$this->UseLangs(true);
	}

	protected function configMapping(): array
	{
		return [
			\RainLoop\Plugins\Property::NewInstance('remember_days')
				->SetLabel('Days a browser is remembered')
				->SetType(\RainLoop\Enumerations\PluginPropertyType::INT)
				->SetDefaultValue(30),
			\RainLoop\Plugins\Property::NewInstance('require_enrolled')
				->SetLabel('Refuse to link an account that has no 2FA')
				->SetType(\RainLoop\Enumerations\PluginPropertyType::BOOL)
				->SetDefaultValue(true),
			\RainLoop\Plugins\Property::NewInstance('max_attempts')
				->SetLabel('Wrong codes before the account is locked for linking')
				->SetType(\RainLoop\Enumerations\PluginPropertyType::INT)
				->SetDefaultValue(5),
			\RainLoop\Plugins\Property::NewInstance('lock_minutes')
				->SetLabel('Lock duration in minutes')
				->SetType(\RainLoop\Enumerations\PluginPropertyType::INT)
				->SetDefaultValue(10),
		];
	}

	/** Secret of an account that has 2FA enabled (official two-factor-auth plugin), else null. */
	private function secretOf(string $sEmail): ?string
	{
		$aData = \json_decode((string) $this->storage()->Get($sEmail, StorageType::CONFIG, 'two_factor'), true);
		return \is_array($aData) && !empty($aData['Enable']) && !empty($aData['Secret'])
			? (string) $aData['Secret'] : null;
	}

	// ------------------------------------------------------------- remembered browser

	private function rememberDays(): int
	{
		return \max(1, (int) $this->Config()->Get('plugin', 'remember_days', 30));
	}

	private function cookieName(string $sMain, string $sLinked): string
	{
		return 'sm2fa_' . \substr(\hash('sha256', $sMain . "\0" . $sLinked), 0, 20);
	}

	private function key(): string
	{
		return \hash('sha256', APP_SALT . self::MARKER, true);
	}

	private function sign(string $sData): string
	{
		return \hash_hmac('sha256', $sData, $this->key());
	}

	private function fingerprint(string $sSecret): string
	{
		return \substr(\hash_hmac('sha256', $sSecret, $this->key()), 0, 16);
	}

	// ------------------------------------------------------------- helpers

	private function normalize(string $sEmail): string
	{
		return \strtolower(\SnappyMail\IDN::emailToAscii(\trim($sEmail)));
	}

	private function storage(): \RainLoop\Providers\Storage
	{
		return $this->Manager()->Actions()->StorageProvider();
	}

	private function refuse(string $sReason, string $sMessage): void
	{
		throw new ClientException(Notifications::AuthError, null, self::MARKER . ":{$sReason} - {$sMessage}");
	}
}
