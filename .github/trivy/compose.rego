# METADATA
# title: Servicos do Docker Compose executados em modo privilegiado
# description: O modo privilegiado amplia o acesso do conteiner aos recursos do host.
# custom:
#   id: COMPOSE-0001
#   severity: HIGH
#   input:
#     selector:
#       - type: yaml
package user.compose.privileged

import rego.v1

deny contains message if {
	some name, service in input.services
	service.privileged == true
	message := sprintf("O servico %q usa privileged: true.", [name])
}
