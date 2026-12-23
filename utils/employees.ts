import type { Employee } from '@/types/finance'

/**
 * Quem pode ser escolhido como corretor numa venda, no funil e no portal.
 *
 * O vínculo "Comissionado" descreve o corretor autônomo, mas não é o único
 * caso: existe quem seja CLT ou PJ e também venda. Por isso o cargo conta —
 * assim um colaborador PJ com cargo de corretor aparece nas telas comerciais
 * sem que o cadastro precise mentir sobre o vínculo dele.
 */
export function isBrokerEmployee(employee: Pick<Employee, 'employmentType' | 'roleTitle'>): boolean {
  if (employee.employmentType === 'commission_only')
    return true

  return /corretor/i.test(employee.roleTitle ?? '')
}

export type BeneficiaryKind = 'supplier' | 'employee' | 'broker'

/**
 * Tipo de beneficiário numa conta a pagar. Aqui vale só o vínculo
 * "Comissionado" (o do corretor que vem do MeMude Connect): quem é CLT ou PJ
 * e também vende recebe salário como colaborador. Cada cadastro aparece em
 * uma lista só.
 */
export function employeeBeneficiaryKind(employee?: Pick<Employee, 'employmentType'>): 'employee' | 'broker' {
  return employee?.employmentType === 'commission_only' ? 'broker' : 'employee'
}
