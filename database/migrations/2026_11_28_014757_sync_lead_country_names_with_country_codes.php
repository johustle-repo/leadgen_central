<?php

use App\Support\CountryRegions;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Repair leads whose country name names a different country than their
     * code (e.g. "Chile" with AR), left behind when the lead form changed
     * only the code. The code is what the form shows and edits, so it wins.
     */
    public function up(): void
    {
        DB::table('leads')
            ->whereNotNull('country_code')
            ->whereNotNull('country')
            ->select(['id', 'country', 'country_code'])
            ->chunkById(1000, function ($leads): void {
                foreach ($leads as $lead) {
                    $code = strtoupper((string) $lead->country_code);
                    $name = CountryRegions::COUNTRIES[$code]['name'] ?? null;
                    $namedCode = CountryRegions::codeForName((string) $lead->country);

                    if ($name !== null && $namedCode !== null && $namedCode !== $code) {
                        DB::table('leads')->where('id', $lead->id)->update(['country' => $name]);
                    }
                }
            });
    }

    /**
     * The replaced names were wrong, so there is nothing to restore.
     */
    public function down(): void
    {
        //
    }
};
